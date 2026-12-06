-- Playwright 端到端测试的固定数据（H2 语法，可重复执行）。
-- 账号密码统一 Demo@1234，BCrypt 哈希沿用 02-seed.sql 的演示账号。
MERGE INTO user_account (id, username, password, email, phone, role, status) KEY (id) VALUES
  (1, 'admin', '$2a$10$uI/WHCV90LEGx6BXD.2TM.ViNSEeN4s1G.It/i9c35N0aWX6AZ0j6', 'admin@example.com', NULL, 'ADMIN', 'ENABLED'),
  (2, 'student01', '$2a$10$HUKiDGdAFvUCNvMH1eZg9.xps.a0xlmt4HOIYCiXA6Hoojlrgn1mO', 'student01@example.com', '13800000001', 'STUDENT', 'ENABLED'),
  (3, 'company01', '$2a$10$k0q4qvb9f2F/ZKbwtzuscuf3XQ.ljAlyowerQ1QgUa8.eaj0TZUEC', 'company01@example.com', '13800000002', 'COMPANY', 'ENABLED');

MERGE INTO student_profile
  (id, user_id, real_name, gender, age, phone, email, school, major, education_level, gpa, expected_position)
KEY (id) VALUES
  (1, 2, '夏遂冬', '男', 22, '13800000001', 'student01@example.com',
   '南昌大学', '软件工程', '本科', '3.7/4.0', 'Java 后端开发工程师');

MERGE INTO company
  (id, user_id, company_name, industry, company_size, contact_name, contact_phone, description, review_status)
KEY (id) VALUES
  (1, 3, '星海科技（演示企业）', '互联网/软件', '100-499人', '王经理', '13800000002',
   '一家虚构的演示企业，用于端到端测试。', 'APPROVED');

MERGE INTO job
  (id, company_id, job_name, job_type, city, salary_range, education_requirement,
   major_requirement, skill_requirement, description, status, view_count)
KEY (id) VALUES
  (1, 1, 'Java 后端开发工程师', '全职', '南昌', '10-15K', '本科',
   '计算机相关专业', 'Java / Spring Boot / MySQL / MyBatis',
   '负责招聘平台后端接口开发，参与需求评审与数据库设计。', 'PUBLISHED', 12);

MERGE INTO resume
  (id, student_id, resume_name, resume_type, target_position, school, major, education_level)
KEY (id) VALUES
  (1, 1, '测试简历', 'ONLINE', 'Java 后端开发工程师', '南昌大学', '软件工程', '本科');
