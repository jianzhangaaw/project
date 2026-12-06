package com.recruit_resume.support;

import com.recruit_resume.security.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 安全类集成测试的公共基类。
 *
 * <p>使用 H2 内存库（test profile），不需要本机 MySQL；每个用例前清空业务表，
 * 用例之间互不影响。所有用例通过 MockMvc 走真实拦截器 + 控制器 + MyBatis，
 * 断言的是 HTTP 响应和数据库里的实际状态，而不是 mock 调用次数。
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
public abstract class SecurityIntegrationTestSupport {

    private static final String[] TABLES_IN_DELETE_ORDER = {
            "notification",
            "job_application",
            "resume_snapshot",
            "resume",
            "student_experience",
            "student_skill",
            "company_draft",
            "job",
            "company",
            "student_profile",
            "file_resource",
            "user_account",
    };

    @Autowired
    protected MockMvc mockMvc;

    @Autowired
    protected JdbcTemplate jdbc;

    @Autowired
    protected JwtTokenProvider jwtTokenProvider;

    @BeforeEach
    void cleanDatabase() {
        for (String table : TABLES_IN_DELETE_ORDER) {
            jdbc.update("DELETE FROM " + table);
        }
    }

    protected long insertUser(String username, String role) {
        return insertUser(username, role, "ENABLED");
    }

    protected long insertUser(String username, String role, String status) {
        jdbc.update("INSERT INTO user_account (username, password, role, status) VALUES (?, ?, ?, ?)",
                username, "$2a$10$0123456789012345678901234567890123456789012345678901", role, status);
        return jdbc.queryForObject("SELECT id FROM user_account WHERE username = ?", Long.class, username);
    }

    protected String tokenFor(long userId) {
        String username = jdbc.queryForObject("SELECT username FROM user_account WHERE id = ?", String.class, userId);
        String role = jdbc.queryForObject("SELECT role FROM user_account WHERE id = ?", String.class, userId);
        return "Bearer " + jwtTokenProvider.createToken(userId, username, role);
    }

    protected long insertCompany(long userId, String reviewStatus) {
        jdbc.update("INSERT INTO company (user_id, company_name, review_status) VALUES (?, ?, ?)",
                userId, "测试企业-" + userId, reviewStatus);
        return jdbc.queryForObject("SELECT id FROM company WHERE user_id = ?", Long.class, userId);
    }

    protected long insertJob(long companyId, String status, String jobName) {
        jdbc.update("INSERT INTO job (company_id, job_name, status, view_count) VALUES (?, ?, ?, 0)",
                companyId, jobName, status);
        return jdbc.queryForObject("SELECT id FROM job WHERE company_id = ? AND job_name = ?",
                Long.class, companyId, jobName);
    }

    protected long insertStudentProfile(long userId) {
        jdbc.update("INSERT INTO student_profile (user_id, real_name) VALUES (?, ?)", userId, "学生" + userId);
        return jdbc.queryForObject("SELECT id FROM student_profile WHERE user_id = ?", Long.class, userId);
    }

    protected long insertFile(long uploaderId, String businessType) {
        jdbc.update("""
                        INSERT INTO file_resource (uploader_id, file_name, file_type, file_url, file_size, business_type)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                uploaderId, "test." + businessType.toLowerCase(), "pdf", "file:///tmp/test", 1024L, businessType);
        return jdbc.queryForObject("SELECT id FROM file_resource WHERE uploader_id = ? AND business_type = ?",
                Long.class, uploaderId, businessType);
    }

    protected long insertResume(long studentId, Long fileId) {
        jdbc.update("""
                        INSERT INTO resume (student_id, resume_name, resume_type, target_position, file_id, school, major)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                studentId, "测试简历", "ONLINE", "后端开发", fileId, "测试大学", "软件工程");
        return jdbc.queryForObject("SELECT id FROM resume WHERE student_id = ?", Long.class, studentId);
    }

    protected long insertExperience(long studentId, Long fileId) {
        jdbc.update("""
                        INSERT INTO student_experience
                            (student_id, experience_type, title, file_id, sort_order)
                        VALUES (?, 'PROJECT', '测试项目', ?, 0)
                        """,
                studentId, fileId);
        return jdbc.queryForObject("SELECT id FROM student_experience WHERE student_id = ?", Long.class, studentId);
    }

    protected long insertSkill(long studentId, Long fileId) {
        jdbc.update("""
                        INSERT INTO student_skill (student_id, skill_name, proficiency, file_id)
                        VALUES (?, 'Java', '熟悉', ?)
                        """,
                studentId, fileId);
        return jdbc.queryForObject("SELECT id FROM student_skill WHERE student_id = ?", Long.class, studentId);
    }

    protected String jobStatus(long jobId) {
        return jdbc.queryForObject("SELECT status FROM job WHERE id = ?", String.class, jobId);
    }

    protected Long jobCompanyId(long jobId) {
        return jdbc.queryForObject("SELECT company_id FROM job WHERE id = ?", Long.class, jobId);
    }

    protected int jobViewCount(long jobId) {
        return jdbc.queryForObject("SELECT view_count FROM job WHERE id = ?", Integer.class, jobId);
    }

    protected String companyReviewStatus(long companyId) {
        return jdbc.queryForObject("SELECT review_status FROM company WHERE id = ?", String.class, companyId);
    }

    protected Long companyUserId(long companyId) {
        return jdbc.queryForObject("SELECT user_id FROM company WHERE id = ?", Long.class, companyId);
    }

    protected Long resumeFileId(long resumeId) {
        return jdbc.queryForObject("SELECT file_id FROM resume WHERE id = ?", Long.class, resumeId);
    }

    protected Long resumeStudentId(long resumeId) {
        return jdbc.queryForObject("SELECT student_id FROM resume WHERE id = ?", Long.class, resumeId);
    }

    protected Long experienceStudentId(long experienceId) {
        return jdbc.queryForObject("SELECT student_id FROM student_experience WHERE id = ?", Long.class, experienceId);
    }

    protected Long skillStudentId(long skillId) {
        return jdbc.queryForObject("SELECT student_id FROM student_skill WHERE id = ?", Long.class, skillId);
    }

    protected Long skillFileId(long skillId) {
        return jdbc.queryForObject("SELECT file_id FROM student_skill WHERE id = ?", Long.class, skillId);
    }
}
