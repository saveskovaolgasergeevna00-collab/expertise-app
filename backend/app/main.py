from datetime import date, timedelta
from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],  # адрес вашего локального сайта
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

applications = []


def loop_id():
    k = 1
    while True:
        yield k
        k += 1


new_id = loop_id()


def count_business_days(start_date: date, end_date: date) -> int:
    """Считает количество рабочих дней (пн-пт) между start_date и end_date."""
    if end_date <= start_date:
        return 0
    days = 0
    current = start_date
    while current < end_date:
        if current.weekday() < 5:  # 0..4 = пн..пт
            days += 1
        current += timedelta(days=1)
    return days


class NewApplication(BaseModel):
    title: str = Field(..., max_length=255)
    publication_date: date = Field(...)

    @field_validator("title")
    @classmethod
    def title_is_not_empty(cls, v: str):
        v = v.strip()
        if not v:
            raise ValueError("Empty title")
        return v


@app.get("/health")
def health_check():
    return Response(status_code=200)


@app.get("/")
def root():
    return {"message": "hello"}


@app.post("/applications")
def create_application(applic: NewApplication):
    business_days_left = count_business_days(date.today(), applic.publication_date)
    if business_days_left < 15:
        raise HTTPException(
            status_code=400,
            detail="До даты публикации должно быть не менее 15 рабочих дней",
        )

    new_application = {
        "id": next(new_id),
        "title": applic.title,
        "publication_date": applic.publication_date,
        "business_days_left": business_days_left,
        "is_critical": business_days_left <= 15,
        "author_id": None,
        "status": "Created",
    }
    applications.append(new_application)
    return new_application


@app.get("/applications")
def get_application(id: int | None = None):
    if id is None:
        return applications
    a = next((item for item in applications if item.get("id") == id), None)
    if a is None:
        raise HTTPException(status_code=404, detail="Application is not exist")
    return a