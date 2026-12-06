-- H2（MODE=MySQL）测试建表脚本。
-- 与 src/main/resources/db/schema.sql 保持字段一致，但去掉 ENGINE/COMMENT/外键/检查约束，
-- 因为测试只验证业务行为，不验证 MySQL 专有 DDL；生产库结构仍由 db/schema.sql 管理。
-- 测试库不依赖外部 MySQL，CI 干净环境可直接运行。

CREATE TABLE IF NOT EXISTS user_account (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL,
    password VARCHAR(100) NOT NULL,
    email VARCHAR(100),
    phone VARCHAR(20),
    role VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ENABLED',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_user_account_username UNIQUE (username),
    CONSTRAINT uk_user_account_email UNIQUE (email),
    CONSTRAINT uk_user_account_phone UNIQUE (phone)
);

CREATE TABLE IF NOT EXISTS file_resource (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    uploader_id BIGINT NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    file_type VARCHAR(50) NOT NULL,
    file_url VARCHAR(255) NOT NULL,
    file_size BIGINT NOT NULL DEFAULT 0,
    business_type VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS student_profile (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    real_name VARCHAR(50),
    gender VARCHAR(10),
    age INT,
    hometown VARCHAR(100),
    political_status VARCHAR(50),
    phone VARCHAR(20),
    email VARCHAR(100),
    wechat VARCHAR(50),
    qq VARCHAR(30),
    school VARCHAR(100),
    major VARCHAR(100),
    education_level VARCHAR(50),
    gpa VARCHAR(20),
    graduation_date DATE,
    expected_position VARCHAR(100),
    expected_city VARCHAR(100),
    expected_salary VARCHAR(50),
    self_intro CLOB,
    avatar_file_id BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_student_profile_user UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS student_skill (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    student_id BIGINT NOT NULL,
    skill_name VARCHAR(50) NOT NULL,
    skill_type VARCHAR(50),
    proficiency VARCHAR(20),
    years DECIMAL(3,1) DEFAULT 0,
    file_id BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS student_experience (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    student_id BIGINT NOT NULL,
    experience_type VARCHAR(30) NOT NULL,
    title VARCHAR(100) NOT NULL,
    time_range VARCHAR(100),
    role_name VARCHAR(100),
    description CLOB,
    file_id BIGINT,
    sort_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS resume (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    student_id BIGINT NOT NULL,
    resume_name VARCHAR(100) NOT NULL,
    resume_type VARCHAR(20) NOT NULL,
    target_position VARCHAR(100),
    file_id BIGINT,
    school VARCHAR(100),
    major VARCHAR(100),
    education_level VARCHAR(50),
    graduation_date DATE,
    skill_tags VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS resume_template (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    template_name VARCHAR(100) NOT NULL,
    template_code VARCHAR(50) NOT NULL,
    cover_file_id BIGINT,
    description VARCHAR(500),
    enabled TINYINT NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    version INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_resume_template_code UNIQUE (template_code)
);

CREATE TABLE IF NOT EXISTS resume_snapshot (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    resume_id BIGINT NOT NULL,
    student_id BIGINT NOT NULL,
    template_id BIGINT NOT NULL,
    snapshot_json CLOB NOT NULL,
    html_content CLOB NOT NULL,
    generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_resume_snapshot_resume UNIQUE (resume_id)
);

CREATE TABLE IF NOT EXISTS company (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT NOT NULL,
    company_name VARCHAR(100) NOT NULL,
    industry VARCHAR(100),
    company_size VARCHAR(50),
    contact_name VARCHAR(50),
    contact_phone VARCHAR(20),
    description CLOB,
    logo_file_id BIGINT,
    review_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    review_reason VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_company_user UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS company_draft (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT NOT NULL,
    company_name VARCHAR(100),
    industry VARCHAR(100),
    company_size VARCHAR(50),
    contact_name VARCHAR(50),
    contact_phone VARCHAR(20),
    description CLOB,
    logo_file_id BIGINT,
    review_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    review_reason VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS job (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT NOT NULL,
    job_name VARCHAR(100) NOT NULL,
    job_type VARCHAR(50),
    city VARCHAR(100),
    salary_range VARCHAR(50),
    education_requirement VARCHAR(50),
    major_requirement VARCHAR(100),
    skill_requirement VARCHAR(255),
    description CLOB,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    review_reason VARCHAR(255),
    view_count INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS job_application (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    job_id BIGINT NOT NULL,
    company_id BIGINT NOT NULL,
    student_id BIGINT NOT NULL,
    resume_id BIGINT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    remark VARCHAR(255),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_job_application_job_student UNIQUE (job_id, student_id)
);

CREATE TABLE IF NOT EXISTS notification (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    receiver_id BIGINT NOT NULL,
    title VARCHAR(100) NOT NULL,
    content VARCHAR(500) NOT NULL,
    type VARCHAR(50) NOT NULL,
    is_read TINYINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

MERGE INTO resume_template (template_name, template_code, description, enabled, sort_order, version)
KEY (template_code)
VALUES ('经典专业版', 'classic', '适合大多数校园招聘投递，信息完整、结构清晰', 1, 10, 1);
MERGE INTO resume_template (template_name, template_code, description, enabled, sort_order, version)
KEY (template_code)
VALUES ('紧凑校园版', 'compact', '适合经历较多的应届生，版面紧凑、重点明确', 1, 20, 1);
MERGE INTO resume_template (template_name, template_code, description, enabled, sort_order, version)
KEY (template_code)
VALUES ('项目突出版', 'project', '突出项目与技能成果，适合技术岗位投递', 1, 30, 1);
