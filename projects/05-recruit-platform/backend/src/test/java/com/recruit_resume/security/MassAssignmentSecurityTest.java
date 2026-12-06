package com.recruit_resume.security;

import com.recruit_resume.support.SecurityIntegrationTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P0-1：通用更新/创建接口不能批量赋值。
 *
 * <p>这些用例在修复前应当是红的：旧实现把整个请求体交给 updateById，
 * 企业可以把自己的岗位直接改成 PUBLISHED，或把 companyId 改到别家。
 */
class MassAssignmentSecurityTest extends SecurityIntegrationTestSupport {

    @Test
    void companyCannotPublishOwnJobThroughGenericPut() throws Exception {
        long userId = insertUser("company_publish", "COMPANY");
        long companyId = insertCompany(userId, "APPROVED");
        long jobId = insertJob(companyId, "DRAFT", "Java 后端开发");

        mockMvc.perform(put("/api/jobs/" + jobId)
                        .header("Authorization", tokenFor(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobName\":\"Java 后端开发\",\"status\":\"PUBLISHED\"}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals("DRAFT", jobStatus(jobId));
    }

    @Test
    void companyCannotMoveJobToAnotherCompany() throws Exception {
        long ownerId = insertUser("company_owner", "COMPANY");
        long ownerCompanyId = insertCompany(ownerId, "APPROVED");
        long jobId = insertJob(ownerCompanyId, "DRAFT", "前端开发");

        long otherUserId = insertUser("company_other", "COMPANY");
        long otherCompanyId = insertCompany(otherUserId, "APPROVED");

        mockMvc.perform(put("/api/jobs/" + jobId)
                        .header("Authorization", tokenFor(ownerId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobName\":\"前端开发\",\"companyId\":" + otherCompanyId + "}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals(ownerCompanyId, jobCompanyId(jobId));
    }

    @Test
    void companyCannotForgeViewCountOrReviewReason() throws Exception {
        long userId = insertUser("company_viewcount", "COMPANY");
        long companyId = insertCompany(userId, "APPROVED");
        long jobId = insertJob(companyId, "DRAFT", "测试工程师");

        mockMvc.perform(put("/api/jobs/" + jobId)
                        .header("Authorization", tokenFor(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobName\":\"测试工程师\",\"viewCount\":9999,\"reviewReason\":\"已通过\"}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals(0, jobViewCount(jobId));
        assertEquals("DRAFT", jobStatus(jobId));
    }

    @Test
    void companyCanStillUpdateEditableJobFields() throws Exception {
        long userId = insertUser("company_edit", "COMPANY");
        long companyId = insertCompany(userId, "APPROVED");
        long jobId = insertJob(companyId, "DRAFT", "旧岗位名");

        mockMvc.perform(put("/api/jobs/" + jobId)
                        .header("Authorization", tokenFor(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"jobName\":\"新岗位名\",\"city\":\"上海\",\"status\":\"DRAFT\"}"))
                .andExpect(jsonPath("$.code").value(200));

        assertEquals("新岗位名", jdbc.queryForObject("SELECT job_name FROM job WHERE id = ?", String.class, jobId));
        assertEquals("上海", jdbc.queryForObject("SELECT city FROM job WHERE id = ?", String.class, jobId));
        assertEquals("DRAFT", jobStatus(jobId));
    }

    @Test
    void companyCannotSelfApproveThroughGenericCompanyPut() throws Exception {
        long userId = insertUser("company_approve", "COMPANY");
        long companyId = insertCompany(userId, "PENDING");

        mockMvc.perform(put("/api/company/companies/" + companyId)
                        .header("Authorization", tokenFor(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyName\":\"测试企业\",\"reviewStatus\":\"APPROVED\"}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals("PENDING", companyReviewStatus(companyId));
    }

    @Test
    void companyCannotTransferCompanyOwnershipThroughGenericPut() throws Exception {
        long userId = insertUser("company_transfer", "COMPANY");
        long companyId = insertCompany(userId, "PENDING");
        long victimId = insertUser("company_victim", "COMPANY");

        mockMvc.perform(put("/api/company/companies/" + companyId)
                        .header("Authorization", tokenFor(userId))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"companyName\":\"测试企业\",\"userId\":" + victimId + "}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals(userId, companyUserId(companyId));
    }

    @Test
    void studentCannotReassignExperienceToAnotherStudent() throws Exception {
        long studentA = insertUser("student_exp_a", "STUDENT");
        long profileA = insertStudentProfile(studentA);
        long studentB = insertUser("student_exp_b", "STUDENT");
        long profileB = insertStudentProfile(studentB);
        long experienceId = insertExperience(profileA, null);

        mockMvc.perform(put("/api/student/experiences/" + experienceId)
                        .header("Authorization", tokenFor(studentA))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"被转移的项目\",\"studentId\":" + profileB + "}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals(profileA, experienceStudentId(experienceId));
    }

    @Test
    void studentCannotReferenceAnotherUsersResumeFile() throws Exception {
        long studentA = insertUser("student_file_a", "STUDENT");
        long profileA = insertStudentProfile(studentA);
        long fileOfA = insertFile(studentA, "RESUME");

        long studentB = insertUser("student_file_b", "STUDENT");
        insertStudentProfile(studentB);

        mockMvc.perform(post("/api/student/resumes")
                        .header("Authorization", tokenFor(studentB))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeName\":\"盗用简历\",\"resumeType\":\"UPLOAD\","
                                + "\"targetPosition\":\"后端\",\"school\":\"测试大学\",\"major\":\"软件工程\","
                                + "\"fileId\":" + fileOfA + "}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals(0, countResumesWithStudent(profileBOf(studentB)));
    }

    @Test
    void studentCannotAttachForeignFileWhenUpdatingResume() throws Exception {
        long studentA = insertUser("student_upd_a", "STUDENT");
        long profileA = insertStudentProfile(studentA);
        long ownFile = insertFile(studentA, "RESUME");
        long resumeId = insertResume(profileA, ownFile);

        long studentB = insertUser("student_upd_b", "STUDENT");
        insertStudentProfile(studentB);
        long fileOfB = insertFile(studentB, "RESUME");

        mockMvc.perform(put("/api/student/resumes/" + resumeId)
                        .header("Authorization", tokenFor(studentA))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeName\":\"测试简历\",\"resumeType\":\"ONLINE\","
                                + "\"targetPosition\":\"后端\",\"school\":\"测试大学\",\"major\":\"软件工程\","
                                + "\"fileId\":" + fileOfB + "}"))
                .andExpect(jsonPath("$.code").value(403));

        assertEquals(ownFile, resumeFileId(resumeId));
    }

    @Test
    void studentCannotAttachWrongBusinessTypeFile() throws Exception {
        long student = insertUser("student_type", "STUDENT");
        insertStudentProfile(student);
        long logoFile = insertFile(student, "LOGO");

        mockMvc.perform(post("/api/student/resumes")
                        .header("Authorization", tokenFor(student))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"resumeName\":\"类型错误\",\"resumeType\":\"ONLINE\","
                                + "\"targetPosition\":\"后端\",\"school\":\"测试大学\",\"major\":\"软件工程\","
                                + "\"fileId\":" + logoFile + "}"))
                .andExpect(jsonPath("$.code").value(403));
    }

    @Test
    void studentCannotTakeOverAnotherProfileById() throws Exception {
        long victim = insertUser("student_victim", "STUDENT");
        long victimProfile = insertStudentProfile(victim);

        long attacker = insertUser("student_attacker", "STUDENT");

        mockMvc.perform(put("/api/student/profiles/me")
                        .header("Authorization", tokenFor(attacker))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"id\":" + victimProfile
                                + ",\"realName\":\"攻击者\",\"phone\":\"13800000001\","
                                + "\"email\":\"attacker@example.com\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        String victimName = jdbc.queryForObject(
                "SELECT real_name FROM student_profile WHERE id = ?", String.class, victimProfile);
        assertEquals("学生" + victim, victimName);
        assertEquals(1, countProfilesWithUser(attacker));
    }

    private long profileBOf(long userId) {
        return jdbc.queryForObject("SELECT id FROM student_profile WHERE user_id = ?", Long.class, userId);
    }

    private int countResumesWithStudent(long studentId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM resume WHERE student_id = ?", Integer.class, studentId);
    }

    private int countProfilesWithUser(long userId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM student_profile WHERE user_id = ?", Integer.class, userId);
    }
}
