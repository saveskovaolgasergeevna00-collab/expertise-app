import enum


class UserRole(str, enum.Enum):
    AUTHOR = "author"
    SECRETARY = "secretary"
    EXPERT = "expert"
    CHAIR = "chair"
    ADMIN = "admin"


class ApplicationStatus(str, enum.Enum):
    # Базовый каркас статусов; полный маршрут согласования допишем позже
    DRAFT = "draft"
    SUBMITTED = "submitted"


class FileType(str, enum.Enum):
    MATERIAL = "material"          # материал статьи
    CERTIFICATE = "certificate"    # справка
    CONCLUSION = "conclusion"      # заключение