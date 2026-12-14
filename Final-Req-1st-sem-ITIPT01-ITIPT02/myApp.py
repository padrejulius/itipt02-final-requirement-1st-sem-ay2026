from fastapi import FastAPI, HTTPException, Header, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import mysql.connector
from typing import Optional, List
from datetime import datetime

app = FastAPI(title="NutriBantay API System")

activity_history = []

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def serialize_model(model_obj):
    if hasattr(model_obj, "model_dump"):
        return model_obj.model_dump()
    return model_obj.dict()

def get_db_connection():
    try:
        connection = mysql.connector.connect(
            host="localhost",
            user="root",
            password="",
            database="nutribantay_db",
            connection_timeout=10,
        )
        return connection
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Database Connection Error: {err}")


def resolve_child_names(last_name_val: Optional[str], first_name_val: Optional[str], name_val: Optional[str]) -> tuple[str, str, str]:
    last_name = str(last_name_val or "").strip()
    first_name = str(first_name_val or "").strip()
    full_name = str(name_val or "").strip()

    if not last_name and not first_name and full_name:
        parts = full_name.split()
        if len(parts) == 1:
            first_name = parts[0]
        elif len(parts) > 1:
            last_name = parts[-1]
            first_name = " ".join(parts[:-1])

    combined_name = f"{first_name} {last_name}".strip() or full_name
    return last_name, first_name, combined_name


def format_child_record(row: dict) -> dict:
    first_name = str(row.get("first_name") or "").strip()
    last_name = str(row.get("last_name") or "").strip()
    existing_name = str(row.get("name") or "").strip()
    computed_name = f"{first_name} {last_name}".strip() or existing_name
    return {
        **row,
        "last_name": last_name,
        "first_name": first_name,
        "name": computed_name,
    }


# Pydantic Models

class UserRequestCreate(BaseModel):
    user_id: int
    child_id: Optional[int] = None
    schedule_id: Optional[int] = None
    request_type: Optional[str] = "general_request"
    message: str


class ChildModel(BaseModel):
    last_name: Optional[str] = None
    first_name: Optional[str] = None
    name: Optional[str] = None
    dob: str
    gender: str
    age: int
    guardian: str
    contact: str
    purok: str
    weight: float
    height: float
    nutritionalStatus: Optional[str] = None

class VaccineScheduleModel(BaseModel):
    childId: int
    childName: str
    vaccineName: str
    schedDate: str
    schedTime: str
    contact: str
    remarks: Optional[str] = ""
    status: str

@app.get("/")
def read_root():
    return {
        "status": "Online",
        "system": "NutriBantay FastAPI Backend Connection Active",
        "total_queries": len(activity_history),
        "history": activity_history,
    }


def _ensure_user_requests_table(cursor) -> None:
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS user_requests (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            child_id INT NULL,
            schedule_id INT NULL,
            request_type VARCHAR(64) DEFAULT 'general_request',
            message TEXT NOT NULL,
            status VARCHAR(32) DEFAULT 'Pending',
            deleted_by_admin TINYINT(1) DEFAULT 0,
            deleted_by_user TINYINT(1) DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    if not _table_has_column(cursor, "user_requests", "deleted_by_admin"):
        cursor.execute("ALTER TABLE user_requests ADD COLUMN deleted_by_admin TINYINT(1) DEFAULT 0")
    if not _table_has_column(cursor, "user_requests", "deleted_by_user"):
        cursor.execute("ALTER TABLE user_requests ADD COLUMN deleted_by_user TINYINT(1) DEFAULT 0")

def _table_has_column(cursor, table_name: str, column_name: str) -> bool:
    cursor.execute(
        """
        SELECT COUNT(*) AS cnt
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = %s
          AND COLUMN_NAME = %s
        """,
        (table_name, column_name),
    )
    row = cursor.fetchone()
    return bool(row and int(row.get("cnt", 0)) > 0)


# ==========================================
# CHILDREN ENDPOINTS
# ==========================================

@app.post("/api/children")
def add_child(child: ChildModel):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        first_name = " ".join((child.first_name or "").strip().split())
        last_name = " ".join((child.last_name or "").strip().split())

        if not first_name and not last_name and child.name:
            parts = " ".join(str(child.name).strip().split()).split(" ")
            if len(parts) == 1:
                first_name = parts[0]
            elif len(parts) > 1:
                first_name = " ".join(parts[:-1])
                last_name = parts[-1]

        combined_name = f"{first_name} {last_name}".strip()

        cursor.execute(
            """
            SELECT id FROM children
            WHERE LOWER(TRIM(first_name)) = LOWER(%s)
              AND LOWER(TRIM(last_name)) = LOWER(%s)
            LIMIT 1
            """,
            (first_name, last_name),
        )
        if cursor.fetchone():
            raise HTTPException(
                status_code=409,
                detail="Failed, the children already exist!",
            )

        computed_status = compute_nutritional_status_from_age_weight(child.age, child.weight)

        query = """
            INSERT INTO children
            (first_name, last_name, dob, gender, age, guardian, contact, purok, weight, height, nutritional_status)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """
        values = (
            first_name,
            last_name,
            child.dob,
            child.gender,
            child.age,
            child.guardian,
            child.contact,
            child.purok,
            child.weight,
            child.height,
            computed_status,
        )
        cursor.execute(query, values)
        conn.commit()
        child_id = cursor.lastrowid

        activity_history.insert(0, {
            "action": f"Added new child: {combined_name}",
            "data": {**serialize_model(child), "first_name": first_name, "last_name": last_name, "nutritional_status": computed_status},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {
            "success": True,
            "message": "Child record successfully saved to database!",
            "child_id": child_id,
            "id": child_id,
            "data": {
                "id": child_id,
                "first_name": first_name,
                "last_name": last_name,
                "name": combined_name,
                "nutritional_status": computed_status,
            },
        }
    except HTTPException:
        raise
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to insert child record: {err}")
    finally:
        cursor.close()
        conn.close()

@app.get("/api/children")
def get_children():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT * FROM children WHERE is_archived = 0 OR is_archived IS NULL ORDER BY id DESC")
        records = [format_child_record(row) for row in cursor.fetchall()]
        return {"success": True, "data": records}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch children records: {err}")
    finally:
        cursor.close()
        conn.close()

@app.get("/api/children/archived")
def get_archived_children():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT * FROM children WHERE is_archived = 1 ORDER BY id DESC")
        result = [format_child_record(row) for row in cursor.fetchall()]
        return {"success": True, "data": result}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch archived children: {err}")
    finally:
        cursor.close()
        conn.close()

@app.put("/api/children/{child_id}/archive")
def archive_child(child_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("UPDATE children SET is_archived = 1 WHERE id = %s", (child_id,))
        cursor.execute(
            "UPDATE vaccine_schedules SET is_archived = 1 WHERE child_id = %s AND (is_archived = 0 OR is_archived IS NULL)",
            (child_id,)
        )
        conn.commit()

        activity_history.insert(0, {
            "action": f"Archived child and active schedules (ID: {child_id})",
            "data": {"child_id": child_id},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Child and associated schedules successfully archived"}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to archive child: {err}")
    finally:
        cursor.close()
        conn.close()

@app.get("/api/children/fully-immunized")
def get_fully_immunized_children():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        query = "SELECT * FROM children WHERE overall_status = 'Fully Immunized' ORDER BY id DESC"
        cursor.execute(query)
        records = [format_child_record(row) for row in cursor.fetchall()]
        return {"success": True, "data": records}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch fully immunized children: {err}")
    finally:
        cursor.close()
        conn.close()

@app.get("/api/children/{child_id}")
def get_child_by_id(child_id: int):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT * FROM children WHERE id = %s", (child_id,))
        record = cursor.fetchone()
        if not record:
            raise HTTPException(status_code=404, detail="Child not found")
        return {"success": True, "data": format_child_record(record)}
    except HTTPException:
        raise
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch child: {err}")
    finally:
        cursor.close()
        conn.close()

@app.put("/api/children/{child_id}")
def update_child(child_id: int, child: ChildModel):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        last_name, first_name, combined_name = resolve_child_names(child.last_name, child.first_name, child.name)
        computed_status = compute_nutritional_status_from_age_weight(child.age, child.weight)

        query = """
            UPDATE children 
            SET last_name = %s, first_name = %s, dob = %s, gender = %s, age = %s, guardian = %s, 
                contact = %s, purok = %s, weight = %s, height = %s, nutritional_status = %s
            WHERE id = %s
        """
        values = (
            last_name,
            first_name,
            child.dob,
            child.gender,
            child.age,
            child.guardian,
            child.contact,
            child.purok,
            child.weight,
            child.height,
            computed_status,
            child_id,
        )
        cursor.execute(query, values)
        conn.commit()

        activity_history.insert(0, {
            "action": f"Updated child record: {combined_name} (ID: {child_id})",
            "data": {**serialize_model(child), "last_name": last_name, "first_name": first_name, "nutritional_status": computed_status},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {
            "success": True,
            "message": "Child record successfully updated!",
            "data": {
                "id": child_id,
                "last_name": last_name,
                "first_name": first_name,
                "name": combined_name,
                "nutritional_status": computed_status,
            },
        }
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to update child record: {err}")
    finally:
        cursor.close()
        conn.close()

@app.put("/api/children/restore/{child_id}")
def restore_child(child_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("UPDATE children SET is_archived = 0 WHERE id = %s", (child_id,))
        conn.commit()

        activity_history.insert(0, {
            "action": f"Restored child (ID: {child_id})",
            "data": {"child_id": child_id},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Child successfully restored"}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to restore child: {err}")
    finally:
        cursor.close()
        conn.close()


# ==========================================
# VACCINATION & VACCINE SCHEDULES ENDPOINTS
# ==========================================

class VaccineItem(BaseModel):
    vaccine_name: str
    status: str
    date_given: Optional[str] = None

class FullVaccinationPayload(BaseModel):
    child_id: int
    overall_status: str
    vaccines: List[VaccineItem]

@app.get("/api/vaccinations/{child_id}")
def get_child_vaccinations(child_id: int):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT * FROM child_vaccinations WHERE child_id = %s", (child_id,))
        records = cursor.fetchall()
        return {"success": True, "data": records}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch vaccinations: {err}")
    finally:
        cursor.close()
        conn.close()

@app.post("/api/children/save-full-vaccination")
def save_full_vaccination(data: FullVaccinationPayload):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        update_child_query = "UPDATE children SET overall_status = %s WHERE id = %s"
        cursor.execute(update_child_query, (data.overall_status, data.child_id))

        for vac in data.vaccines:
            upsert_vaccine_query = """
                INSERT INTO child_vaccinations (child_id, vaccine_name, date_given, status) 
                VALUES (%s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE status = VALUES(status), date_given = VALUES(date_given)
            """
            cursor.execute(upsert_vaccine_query, (
                data.child_id,
                vac.vaccine_name,
                vac.date_given if vac.date_given else None,
                vac.status,
            ))

        conn.commit()

        activity_history.insert(0, {
            "action": f"Saved full vaccination for child ID: {data.child_id}",
            "data": serialize_model(data),
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Overall status and vaccination records successfully saved!"}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to save full vaccination record: {err}")
    finally:
        cursor.close()
        conn.close()


@app.get("/api/vaccine-schedules")
def get_all_vaccine_schedules():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        query = """
            SELECT vs.*, c.is_archived AS child_is_archived, c.purok
            FROM vaccine_schedules vs
            LEFT JOIN children c ON vs.child_id = c.id
            ORDER BY vs.id DESC
        """
        cursor.execute(query)
        rows = cursor.fetchall()
        data = []
        for row in rows:
            data.append({
                "id": row["id"],
                "childId": row["child_id"],
                "child_id": row["child_id"],
                "childName": row["child_name"],
                "child_name": row["child_name"],
                "vaccineName": row["vaccine_name"],
                "vaccine_name": row["vaccine_name"],
                "schedDate": str(row["sched_date"]) if row["sched_date"] else "",
                "sched_date": str(row["sched_date"]) if row["sched_date"] else "",
                "schedTime": str(row["sched_time"]) if row["sched_time"] else "",
                "sched_time": str(row["sched_time"]) if row["sched_time"] else "",
                "contact": row["contact"],
                "remarks": row["remarks"],
                "status": row["status"],
                "is_archived": row.get("is_archived", 0),
                "child_is_archived": row.get("child_is_archived", 0),
                "purok": row.get("purok") or "Purok 1",
            })
        return {"success": True, "data": data}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch vaccine schedules: {err}")
    finally:
        cursor.close()
        conn.close()


@app.post("/api/vaccine-schedules")
def add_vaccine_schedule(sched: VaccineScheduleModel):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT id, is_archived FROM children WHERE id = %s", (sched.childId,))
        child_row = cursor.fetchone()
        if child_row and child_row.get("is_archived") == 1:
            return {
                "success": False,
                "message": "Cannot set schedule: this child record is archived.",
            }

        check_query = """
            SELECT id FROM vaccine_schedules 
            WHERE child_id = %s 
              AND (is_archived = 0 OR is_archived IS NULL)
        """
        cursor.execute(check_query, (sched.childId,))
        existing = cursor.fetchone()
        if existing:
            return {
                "success": False,
                "message": "This child already has an active scheduled appointment. Please archive the old schedule first to create a new one.",
            }

        insert_query = """
            INSERT INTO vaccine_schedules 
            (child_id, child_name, vaccine_name, sched_date, sched_time, contact, remarks, status, is_archived)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 0)
        """
        values = (
            sched.childId,
            sched.childName,
            sched.vaccineName,
            sched.schedDate,
            sched.schedTime,
            sched.contact,
            sched.remarks,
            sched.status,
        )
        cursor.execute(insert_query, values)
        conn.commit()
        schedule_id = cursor.lastrowid

        activity_history.insert(0, {
            "action": f"Added vaccine schedule for {sched.childName}",
            "data": serialize_model(sched),
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Vaccine schedule successfully saved!", "schedule_id": schedule_id}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to insert vaccine schedule: {err}")
    finally:
        cursor.close()
        conn.close()


@app.get("/api/vaccine-schedules/upcoming")
def get_upcoming_schedules():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        query = """
            SELECT vs.*, c.purok 
            FROM vaccine_schedules vs
            LEFT JOIN children c ON vs.child_id = c.id
            WHERE (vs.is_archived = 0 OR vs.is_archived IS NULL)
              AND (c.is_archived = 0 OR c.is_archived IS NULL)
            ORDER BY vs.sched_date ASC, vs.sched_time ASC
        """
        cursor.execute(query)
        rows = cursor.fetchall()
        data = []
        for row in rows:
            data.append({
                "id": row["id"],
                "child_id": row["child_id"],
                "child_name": row["child_name"],
                "vaccine_name": row["vaccine_name"],
                "sched_date": str(row["sched_date"]) if row["sched_date"] else "",
                "sched_time": str(row["sched_time"]) if row["sched_time"] else "",
                "contact": row["contact"],
                "remarks": row["remarks"],
                "status": row["status"],
                "purok": row.get("purok") or "Purok 1",
            })
        return {"success": True, "data": data}
    except mysql.connector.Error as err:
        return {"success": False, "message": str(err)}
    finally:
        cursor.close()
        conn.close()

@app.get("/api/schedules/archived")
def get_archived_schedules():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        query = """
            SELECT vs.*, c.purok 
            FROM vaccine_schedules vs
            LEFT JOIN children c ON vs.child_id = c.id
            WHERE vs.is_archived = 1
            ORDER BY vs.sched_date DESC
        """
        cursor.execute(query)
        rows = cursor.fetchall()
        data = []
        for row in rows:
            data.append({
                "id": row["id"],
                "child_id": row["child_id"],
                "childName": row["child_name"],
                "vaccineType": row["vaccine_name"],
                "date": str(row["sched_date"]) if row["sched_date"] else "",
                "purok": row.get("purok") or "Purok 1",
            })
        return {"success": True, "data": data}
    except mysql.connector.Error as err:
        return {"success": False, "message": str(err)}
    finally:
        cursor.close()
        conn.close()

@app.put("/api/schedules/archive/{schedule_id}")
def archive_schedule(schedule_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("UPDATE vaccine_schedules SET is_archived = 1 WHERE id = %s", (schedule_id,))
        conn.commit()

        activity_history.insert(0, {
            "action": f"Archived schedule ID: {schedule_id}",
            "data": {"schedule_id": schedule_id},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Schedule successfully archived"}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to archive schedule: {err}")
    finally:
        cursor.close()
        conn.close()



@app.put("/api/schedules/restore/{schedule_id}")
def restore_schedule(schedule_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("UPDATE vaccine_schedules SET is_archived = 0 WHERE id = %s", (schedule_id,))
        conn.commit()

        activity_history.insert(0, {
            "action": f"Restored schedule ID: {schedule_id}",
            "data": {"schedule_id": schedule_id},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Schedule restored successfully"}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to restore schedule: {err}")
    finally:
        cursor.close()
        conn.close()

@app.get("/api/vaccine-schedules/{schedule_id}")
def get_schedule_by_id(schedule_id: int):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT * FROM vaccine_schedules WHERE id = %s", (schedule_id,))
        schedule = cursor.fetchone()
        if not schedule:
            return {"success": False, "message": "Schedule not found"}
        data = {
            "id": schedule["id"],
            "childId": schedule["child_id"],
            "childName": schedule["child_name"],
            "vaccineName": schedule["vaccine_name"],
            "schedDate": str(schedule["sched_date"]) if schedule["sched_date"] else "",
            "schedTime": str(schedule["sched_time"]) if schedule["sched_time"] else "",
            "sched_time": str(schedule["sched_time"]) if schedule["sched_time"] else "",
            "contact": schedule["contact"],
            "remarks": schedule["remarks"],
            "status": schedule["status"],
        }
        return {"success": True, "data": data}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch schedule: {err}")
    finally:
        cursor.close()
        conn.close()

@app.put("/api/vaccine-schedules/update/{schedule_id}")
def update_vaccine_schedule(schedule_id: int, payload: dict):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        vaccine_name = payload.get("vaccineName") or payload.get("vaccine_name")
        sched_date = payload.get("schedDate") or payload.get("sched_date")
        sched_time = payload.get("schedTime") or payload.get("sched_time")
        contact = payload.get("contact")
        remarks = payload.get("remarks")
        status = payload.get("status")

        query = """
            UPDATE vaccine_schedules 
            SET vaccine_name = COALESCE(%s, vaccine_name),
                sched_date = COALESCE(%s, sched_date),
                sched_time = COALESCE(%s, sched_time),
                contact = COALESCE(%s, contact),
                remarks = COALESCE(%s, remarks),
                status = COALESCE(%s, status)
            WHERE id = %s
        """
        cursor.execute(query, (vaccine_name, sched_date, sched_time, contact, remarks, status, schedule_id))
        conn.commit()

        activity_history.insert(0, {
            "action": f"Updated vaccine schedule ID: {schedule_id}",
            "data": payload,
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {"success": True, "message": "Schedule updated successfully"}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to update schedule: {err}")
    finally:
        cursor.close()
        conn.close()


# ===================================================================
#  for LOGIN
# ===================================================================

class RegisterRequest(BaseModel):
    lastName: str
    firstName: str
    username: str
    email: str
    password: str


class WeightHistoryCreateRequest(BaseModel):
    weight: float
    height: Optional[float] = None
    nutritional_status: Optional[str] = None

class RoleUpdateRequest(BaseModel):
    role: str  # "Admin" or "User"
    adminPassword: Optional[str] = None


class LoginRequest(BaseModel):
    username: Optional[str] = None
    identifier: Optional[str] = None
    password: str


@app.post("/api/auth/register")
def register_user(req: RegisterRequest):
    last_name = req.lastName.strip()
    first_name = req.firstName.strip()
    username = req.username.strip()
    email = req.email.strip().lower()
    password = req.password

    if not last_name or not first_name or not username or not email or not password:
        raise HTTPException(status_code=400, detail="All fields are required.")

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT id FROM users WHERE LOWER(username) = LOWER(%s) OR LOWER(email) = LOWER(%s)",
            (username, email),
        )
        if cursor.fetchone():
            return {"success": False, "message": "Username or email is already registered."}

        cursor.execute("SELECT COUNT(*) AS total_users FROM users")
        count_row = cursor.fetchone()
        total_users = int(count_row["total_users"]) if count_row else 0
        assigned_role = "Admin" if total_users == 0 else "User"

        insert_query = """
            INSERT INTO users (last_name, first_name, username, email, password, role, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, 1)
        """
        cursor.execute(insert_query, (last_name, first_name, username, email, password, assigned_role))
        conn.commit()
        user_id = cursor.lastrowid

        activity_history.insert(0, {
            "action": f"Registered user '{username}' with role '{assigned_role}'",
            "data": {"user_id": user_id, "username": username, "role": assigned_role},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {
            "success": True,
            "message": f"Account created successfully as {assigned_role}!",
            "data": {
                "id": user_id,
                "lastName": last_name,
                "firstName": first_name,
                "username": username,
                "email": email,
                "role": assigned_role,
            },
        }
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to register user: {err}")
    finally:
        cursor.close()
        conn.close()


@app.post("/api/auth/login")
def login_user(req: LoginRequest):
    login_key = (req.username or req.identifier or "").strip()
    if not login_key or not req.password:
        raise HTTPException(status_code=400, detail="Username and password are required.")

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT * FROM users WHERE username = %s AND password = %s LIMIT 1",
            (login_key, req.password),
        )
        user = cursor.fetchone()
        if not user:
            return {"success": False, "message": "Invalid username or password."}

        if user.get("is_active") != 1:
            return {"success": False, "message": "Account is inactive. Please contact an administrator."}

        return {
            "success": True,
            "message": "Login successful!",
            "user": {
                "id": user["id"],
                "lastName": user["last_name"],
                "firstName": user["first_name"],
                "username": user["username"],
                "email": user["email"],
                "role": user["role"],
            },
        }
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Login failed: {err}")
    finally:
        cursor.close()
        conn.close()


def get_primary_admin_id(cursor) -> Optional[int]:
    cursor.execute("SELECT id FROM users WHERE LOWER(role) = 'admin' AND is_active = 1 ORDER BY id ASC LIMIT 1")
    row = cursor.fetchone()
    return int(row["id"]) if row else None


def require_primary_admin_user(cursor, admin_user_id: Optional[int]):
    if not admin_user_id:
        raise HTTPException(status_code=401, detail="Authentication required.")
    cursor.execute("SELECT id, role, is_active FROM users WHERE id = %s", (admin_user_id,))
    caller = cursor.fetchone()
    if not caller or caller.get("is_active") != 1:
        raise HTTPException(status_code=401, detail="Account inactive or not found.")
    if str(caller.get("role", "")).lower() != "admin":
        raise HTTPException(status_code=403, detail="Access denied: Admin privilege required.")

    primary_admin_id = get_primary_admin_id(cursor)
    if primary_admin_id is None or int(caller["id"]) != primary_admin_id:
        raise HTTPException(status_code=403, detail="Access denied: Only the original admin can manage user roles.")
    return caller


@app.get("/api/users")
def list_users(x_user_id: Optional[int] = Header(default=None, alias="X-User-Id")):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        require_primary_admin_user(cursor, x_user_id)
        cursor.execute(
            "SELECT id, last_name, first_name, username, email, role, is_active, created_at FROM users ORDER BY id ASC"
        )
        users = cursor.fetchall()
        return {"success": True, "data": users}
    except HTTPException:
        raise
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch users: {err}")
    finally:
        cursor.close()
        conn.close()


@app.put("/api/users/{user_id}/role")
def update_user_role(
    user_id: int,
    req: RoleUpdateRequest,
    x_user_id: Optional[int] = Header(default=None, alias="X-User-Id"),
):
    target_role = req.role.strip().capitalize()
    if target_role not in ("Admin", "User"):
        raise HTTPException(status_code=400, detail="Role must be either 'Admin' or 'User'.")

    if not req.adminPassword:
        raise HTTPException(status_code=400, detail="Admin password is required for confirmation.")

    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        caller = require_primary_admin_user(cursor, x_user_id)

        cursor.execute("SELECT password FROM users WHERE id = %s LIMIT 1", (caller["id"],))
        caller_creds = cursor.fetchone()
        if not caller_creds or str(caller_creds.get("password", "")) != req.adminPassword:
            raise HTTPException(status_code=401, detail="Incorrect admin password.")

        if caller["id"] == user_id and target_role != "Admin":
            raise HTTPException(status_code=400, detail="You cannot revoke your own original admin privilege.")

        cursor.execute("SELECT id, username, role FROM users WHERE id = %s", (user_id,))
        target_user = cursor.fetchone()
        if not target_user:
            raise HTTPException(status_code=404, detail="Target user not found.")

        cursor.execute("UPDATE users SET role = %s WHERE id = %s", (target_role, user_id))
        conn.commit()

        action_label = "Promoted" if target_role == "Admin" else "Revoked Admin role for"
        activity_history.insert(0, {
            "action": f"Original Admin ID {caller['id']} {action_label} user '{target_user['username']}' (ID {user_id}) -> '{target_role}'",
            "data": {"target_user_id": user_id, "new_role": target_role, "by_admin_id": caller["id"]},
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        })

        return {
            "success": True,
            "message": f"User '{target_user['username']}' role updated to {target_role}.",
            "data": {"id": user_id, "role": target_role},
        }
    except HTTPException:
        conn.rollback()
        raise
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to update user role: {err}")
    finally:
        cursor.close()
        conn.close()


# ====================================================================
# child-weight-history
# ====================================================================

def record_child_weight_history(cursor, child_id: int, weight: float, height: Optional[float] = None, nutritional_status: Optional[str] = None):
    cursor.execute(
        """
        INSERT INTO child_weight_history (child_id, weight, height, nutritional_status)
        VALUES (%s, %s, %s, %s)
        """,
        (child_id, weight, height, nutritional_status),
    )


@app.get("/api/children/{child_id}/weight-history")
def get_child_weight_history(child_id: int):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT id, child_id, weight, height, nutritional_status, recorded_at
            FROM child_weight_history
            WHERE child_id = %s
            ORDER BY recorded_at ASC, id ASC
            """,
            (child_id,),
        )
        rows = cursor.fetchall()
        history = []
        for row in rows:
            history.append({
                "id": row["id"],
                "child_id": row["child_id"],
                "weight": float(row["weight"]) if row["weight"] is not None else 0.0,
                "height": float(row["height"]) if row["height"] is not None else None,
                "nutritional_status": row.get("nutritional_status") or "",
                "recorded_at": str(row["recorded_at"]) if row["recorded_at"] else "",
            })
        return {"success": True, "data": history}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch weight history: {err}")
    finally:
        cursor.close()
        conn.close()


#=================
# child-history
#=================

@app.post("/api/children/{child_id}/weight-history")
def create_child_weight_history(child_id: int, req: WeightHistoryCreateRequest):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("SELECT id, age, nutritional_status FROM children WHERE id = %s", (child_id,))
        child_row = cursor.fetchone()
        if not child_row:
            raise HTTPException(status_code=404, detail="Child not found.")

        computed_status = req.nutritional_status or compute_nutritional_status_from_age_weight(
            child_row.get("age"),
            req.weight,
        )

        cursor.execute(
            """
            INSERT INTO child_weight_history (child_id, weight, height, nutritional_status)
            VALUES (%s, %s, %s, %s)
            """,
            (child_id, req.weight, req.height, computed_status),
        )
        conn.commit()
        new_id = cursor.lastrowid
        return {
            "success": True,
            "message": "Weight history recorded.",
            "data": {
                "id": new_id,
                "child_id": child_id,
                "weight": req.weight,
                "nutritional_status": computed_status,
            },
        }
    except HTTPException:
        conn.rollback()
        raise
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to save weight history: {err}")
    finally:
        cursor.close()
        conn.close()


#====================================
# COMPUTATION OF NUTRITIONAL STATUS:
#====================================

def compute_nutritional_status_from_age_weight(age_years_val, weight_val) -> str:
    try:
        age_years = float(age_years_val)
        weight = float(weight_val)
    except (TypeError, ValueError):
        return "Normal"

    if age_years <= 0 or weight <= 0:
        return "Normal"

    clamped_years = min(max(age_years, 1.0), 12.0)
    age_months = clamped_years * 12.0

    if age_months <= 12:
        expected_weight = 3.3 + age_months * 0.55
    elif age_months <= 60:
        expected_weight = 9.6 + (age_months - 12) * 0.18
    else:
        expected_weight = 18.24 + (age_months - 60) * 0.25

    ratio = weight / expected_weight if expected_weight > 0 else 1.0

    if ratio < 0.7:
        return "Severely Underweight"
    if ratio < 0.85:
        return "Underweight"
    if ratio > 1.2:
        return "Overweight"
    return "Normal"


#=====================
# USER ENDPOINTS
#=====================

@app.get("/api/user/home")
def get_user_home(user_id: int = Query(...)):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT id, first_name, last_name, username, email, role FROM users WHERE id = %s LIMIT 1",
            (user_id,),
        )
        user_row = cursor.fetchone()
        if not user_row:
            raise HTTPException(status_code=404, detail="User not found")

        user_first = " ".join(str(user_row.get("first_name") or "").strip().split())
        user_last = " ".join(str(user_row.get("last_name") or "").strip().split())
        username = str(user_row.get("username") or "").strip()
        full_name = f"{user_first} {user_last}".strip() or username

        user_payload = {
            "id": int(user_row["id"]),
            "username": username,
            "first_name": user_first,
            "last_name": user_last,
            "full_name": full_name,
            "role": user_row.get("role"),
        }

        children_rows = []
        has_user_id_col = _table_has_column(cursor, "children", "user_id")

        if has_user_id_col:
            cursor.execute(
                """
                SELECT * FROM children
                WHERE (is_archived = 0 OR is_archived IS NULL)
                  AND (
                    user_id = %s
                    OR (
                      user_id IS NULL
                      AND (
                        (%s != '' AND %s != ''
                         AND LOWER(TRIM(first_name)) = LOWER(%s)
                         AND LOWER(TRIM(last_name)) = LOWER(%s))
                        OR (%s != '' AND LOWER(TRIM(guardian)) = LOWER(%s))
                      )
                    )
                  )
                ORDER BY id DESC
                """,
                (user_id, user_first, user_last, user_first, user_last, full_name, full_name),
            )
            raw_children = cursor.fetchall()

            unlinked_ids = [int(r["id"]) for r in raw_children if r.get("user_id") is None]
            if unlinked_ids:
                placeholders_upd = ", ".join(["%s"] * len(unlinked_ids))
                cursor.execute(
                    f"UPDATE children SET user_id = %s WHERE id IN ({placeholders_upd})",
                    tuple([user_id] + unlinked_ids),
                )
                conn.commit()
                for r in raw_children:
                    if int(r["id"]) in unlinked_ids:
                        r["user_id"] = user_id

            children_rows = [format_child_record(r) for r in raw_children]
        else:
            if user_first and user_last:
                cursor.execute(
                    """
                    SELECT * FROM children
                    WHERE (is_archived = 0 OR is_archived IS NULL)
                      AND LOWER(TRIM(first_name)) = LOWER(%s)
                      AND LOWER(TRIM(last_name)) = LOWER(%s)
                    ORDER BY id DESC
                    """,
                    (user_first, user_last),
                )
                children_rows = [format_child_record(r) for r in cursor.fetchall()]

        formatted_children = []
        child_ids = []
        for c in children_rows:
            cid = int(c["id"])
            child_ids.append(cid)

            cursor.execute(
                "SELECT status FROM child_vaccinations WHERE child_id = %s",
                (cid,),
            )
            vac_rows = cursor.fetchall()
            total_vac = len(vac_rows)
            done_vac = sum(
                1 for v in vac_rows if str(v.get("status") or "").strip().lower() in ("given", "completed", "done")
            )

            age_val = c.get("age")
            age_label = f"{age_val} years old" if age_val is not None else ""

            formatted_children.append(
                {
                    "id": cid,
                    "user_id": int(c.get("user_id") or user_id),
                    "name": c.get("name") or "",
                    "purok": c.get("purok") or "Purok 1",
                    "ageLabel": age_label,
                    "feedingStatus": c.get("nutritional_status") or "Not Enrolled",
                    "completedVaccines": done_vac,
                    "totalVaccines": total_vac,
                }
            )

        weight_history = []
        vaccines = []
        feedings = []

        if child_ids:
            placeholders = ", ".join(["%s"] * len(child_ids))

            cursor.execute(
                f"""
                SELECT id, child_id, weight, height, nutritional_status, recorded_at
                FROM child_weight_history
                WHERE child_id IN ({placeholders})
                ORDER BY recorded_at ASC, id ASC
                """,
                tuple(child_ids),
            )
            for wh in cursor.fetchall():
                weight_history.append(
                    {
                        "id": wh.get("id"),
                        "childId": wh.get("child_id"),
                        "weight": float(wh.get("weight") or 0),
                        "recorded_at": str(wh.get("recorded_at") or ""),
                        "nutritional_status": wh.get("nutritional_status") or "Recorded",
                    }
                )

            cursor.execute(
                f"""
                SELECT id, child_id, vaccine_name, date_given, status
                FROM child_vaccinations
                WHERE child_id IN ({placeholders})
                ORDER BY id ASC
                """,
                tuple(child_ids),
            )
            for vr in cursor.fetchall():
                st = str(vr.get("status") or "").strip().lower()
                vaccines.append(
                    {
                        "id": vr.get("id"),
                        "childId": vr.get("child_id"),
                        "vaccineName": vr.get("vaccine_name") or "",
                        "completed": st in ("given", "completed", "done"),
                        "dateGiven": str(vr.get("date_given") or ""),
                    }
                )

            cursor.execute(
                f"""
                SELECT id, child_id, vaccine_name, sched_date, remarks, status
                FROM vaccine_schedules
                WHERE child_id IN ({placeholders})
                  AND (is_archived = 0 OR is_archived IS NULL)
                ORDER BY sched_date DESC, id DESC
                """,
                tuple(child_ids),
            )
            for fs in cursor.fetchall():
                feedings.append(
                    {
                        "id": fs.get("id"),
                        "childId": fs.get("child_id"),
                        "title": fs.get("vaccine_name") or "Health Schedule",
                        "detail": fs.get("remarks") or "",
                        "date": str(fs.get("sched_date") or ""),
                        "status": fs.get("status") or "Scheduled",
                    }
                )

        requests_list = []
        try:
            _ensure_user_requests_table(cursor)
            has_del_user = _table_has_column(cursor, "user_requests", "deleted_by_user")
            if has_del_user:
                cursor.execute(
                    """
                    SELECT id, request_type, message, status, created_at
                    FROM user_requests
                    WHERE user_id = %s
                      AND COALESCE(deleted_by_user, 0) = 0
                    ORDER BY id DESC
                    """,
                    (user_id,),
                )
            else:
                cursor.execute(
                    """
                    SELECT id, request_type, message, status, created_at
                    FROM user_requests
                    WHERE user_id = %s
                    ORDER BY id DESC
                    """,
                    (user_id,),
                )
            for req in cursor.fetchall():
                requests_list.append(
                    {
                        "id": req.get("id"),
                        "request_type": req.get("request_type") or "general_request",
                        "message": req.get("message") or "",
                        "status": req.get("status") or "Pending",
                        "created_at": str(req.get("created_at") or ""),
                    }
                )
        except Exception as req_err:
            print("Warning loading user requests:", req_err)
            requests_list = []

        return {
            "success": True,
            "user": user_payload,
            "children": formatted_children,
            "weight_history": weight_history,
            "vaccines": vaccines,
            "feedings": feedings,
            "requests": requests_list,
        }
    except HTTPException:
        raise
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to load user home data: {err}")
    finally:
        cursor.close()
        conn.close()


@app.post("/api/user/requests")
def create_user_request(req: UserRequestCreate):
    cleaned_msg = (req.message or "").strip()
    if not req.user_id or not cleaned_msg:
        raise HTTPException(status_code=400, detail="user_id and message are required.")

    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        try:
            _ensure_user_requests_table(cursor)
        except Exception as ensure_err:
            print("Warning ensuring user_requests table:", ensure_err)

        cursor.execute(
            """
            INSERT INTO user_requests (user_id, child_id, schedule_id, request_type, message, status)
            VALUES (%s, %s, %s, %s, %s, 'Pending')
            """,
            (
                req.user_id,
                req.child_id,
                req.schedule_id,
                req.request_type or "general_request",
                cleaned_msg,
            ),
        )
        conn.commit()
        req_id = cursor.lastrowid
        return {
            "success": True,
            "id": req_id,
            "message": "Request sent to the Barangay Health Station.",
        }
    except Exception as err:
        conn.rollback()
        print("Error in create_user_request:", repr(err))
        raise HTTPException(status_code=500, detail=f"Failed to submit request: {err}")
    finally:
        cursor.close()
        conn.close()


#========================================
# FOR REQUESTS AND NOTIFICATIONS
#========================================

@app.get("/api/admin/requests")
def get_admin_requests():
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        _ensure_user_requests_table(cursor)

        cursor.execute(
            """
            SELECT
                ur.id,
                ur.user_id,
                ur.child_id,
                ur.schedule_id,
                ur.request_type,
                ur.message,
                ur.status,
                ur.created_at,
                u.first_name,
                u.last_name,
                u.username,
                c.first_name AS child_first_name,
                c.last_name AS child_last_name,
                c.purok
            FROM user_requests ur
            LEFT JOIN users u ON ur.user_id = u.id
            LEFT JOIN children c ON ur.child_id = c.id
            WHERE COALESCE(ur.deleted_by_admin, 0) = 0
            ORDER BY ur.id DESC
            """
        )
        rows = cursor.fetchall()

        data = []
        for row in rows:
            sender_name = (
                f"{row.get('first_name') or ''} {row.get('last_name') or ''}".strip()
                or row.get("username")
                or f"User #{row.get('user_id')}"
            )
            child_name = (
                f"{row.get('child_first_name') or ''} {row.get('child_last_name') or ''}".strip()
                or None
            )
            req_type = str(row.get("request_type") or "schedule_request")

            data.append({
                "id": row["id"],
                "user_id": row.get("user_id"),
                "child_id": row.get("child_id"),
                "schedule_id": row.get("schedule_id"),
                "request_type": req_type,
                "title": "Schedule Request" if "schedule" in req_type.lower() else "User Request",
                "message": row.get("message") or "",
                "senderName": sender_name,
                "childName": child_name,
                "purok": row.get("purok"),
                "status": row.get("status") or "Pending",
                "date": str(row.get("created_at") or ""),
            })

        return {"success": True, "data": data}
    except mysql.connector.Error as err:
        raise HTTPException(status_code=500, detail=f"Failed to fetch user requests: {err}")
    finally:
        cursor.close()
        conn.close()


@app.put("/api/admin/requests/{request_id}/read")
def mark_admin_request_read(request_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        try:
            _ensure_user_requests_table(cursor)
        except Exception as ensure_err:
            print("Warning ensuring user_requests table:", ensure_err)

        cursor.execute(
            """
            UPDATE user_requests
            SET status = CASE
                WHEN status IS NULL OR status = '' OR LOWER(status) = 'pending' THEN 'Read'
                ELSE status
            END
            WHERE id = %s
            """,
            (request_id,),
        )
        conn.commit()
        return {"success": True, "status": "Read"}
    except Exception as err:
        conn.rollback()
        print("Error in mark_admin_request_read:", repr(err))
        raise HTTPException(status_code=500, detail=f"Failed to mark request as read: {err}")
    finally:
        cursor.close()
        conn.close()

@app.put("/api/admin/requests/{request_id}/accept")
def accept_admin_request(request_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        try:
            _ensure_user_requests_table(cursor)
        except Exception as ensure_err:
            print("Warning ensuring user_requests table:", ensure_err)

        cursor.execute(
            "UPDATE user_requests SET status = 'Accepted' WHERE id = %s",
            (request_id,),
        )
        conn.commit()
        return {"success": True, "status": "Accepted", "message": "Schedule request accepted."}
    except Exception as err:
        conn.rollback()
        print("Error in accept_admin_request:", repr(err))
        raise HTTPException(status_code=500, detail=f"Failed to accept request: {err}")
    finally:
        cursor.close()
        conn.close()


@app.put("/api/admin/requests/{request_id}/decline")
def decline_admin_request(request_id: int):
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        try:
            _ensure_user_requests_table(cursor)
        except Exception as ensure_err:
            print("Warning ensuring user_requests table:", ensure_err)

        cursor.execute(
            "UPDATE user_requests SET status = 'Declined' WHERE id = %s",
            (request_id,),
        )
        conn.commit()
        return {"success": True, "status": "Declined", "message": "Schedule request declined."}
    except Exception as err:
        conn.rollback()
        print("Error in decline_admin_request:", repr(err))
        raise HTTPException(status_code=500, detail=f"Failed to decline request: {err}")
    finally:
        cursor.close()
        conn.close()


#===========================
# DELETE REQUESTS ENDPOINT
#===========================

@app.delete("/api/admin/requests/{request_id}")
def delete_request_by_admin(request_id: int):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        _ensure_user_requests_table(cursor)
        cursor.execute(
            "SELECT id, COALESCE(deleted_by_user, 0) AS deleted_by_user FROM user_requests WHERE id = %s",
            (request_id,),
        )
        row = cursor.fetchone()
        if not row:
            return {"success": True, "deleted_from_db": True}

        if int(row.get("deleted_by_user", 0)) == 1:
            cursor.execute("DELETE FROM user_requests WHERE id = %s", (request_id,))
            conn.commit()
            return {"success": True, "deleted_from_db": True, "message": "Request permanently deleted."}

        cursor.execute("UPDATE user_requests SET deleted_by_admin = 1 WHERE id = %s", (request_id,))
        conn.commit()
        return {"success": True, "deleted_from_db": False, "message": "Request removed from admin view."}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete request: {err}")
    finally:
        cursor.close()
        conn.close()


@app.delete("/api/user/requests/{request_id}")
def delete_request_by_user(request_id: int):
    conn = get_db_connection()
    cursor = conn.cursor(dictionary=True)
    try:
        _ensure_user_requests_table(cursor)
        cursor.execute(
            "SELECT id, COALESCE(deleted_by_admin, 0) AS deleted_by_admin FROM user_requests WHERE id = %s",
            (request_id,),
        )
        row = cursor.fetchone()
        if not row:
            return {"success": True, "deleted_from_db": True}

        if int(row.get("deleted_by_admin", 0)) == 1:
            cursor.execute("DELETE FROM user_requests WHERE id = %s", (request_id,))
            conn.commit()
            return {"success": True, "deleted_from_db": True, "message": "Request permanently deleted."}

        cursor.execute("UPDATE user_requests SET deleted_by_user = 1 WHERE id = %s", (request_id,))
        conn.commit()
        return {"success": True, "deleted_from_db": False, "message": "Request removed from user view."}
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to delete request: {err}")
    finally:
        cursor.close()
        conn.close()