package com.recruit_resume.common;

import com.recruit_resume.support.SecurityIntegrationTestSupport;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P1-10：HTTP 状态码必须与业务语义一致，且响应不能泄露数据库内部信息。
 *
 * <p>修复前所有异常 handler 只返回 body，HTTP 状态永远是 200，
 * 监控/网关无法区分故障；DataIntegrityViolation 还会把数据库最具体消息拼进响应。
 */
class HttpStatusTest extends SecurityIntegrationTestSupport {

    @Test
    void missingTokenReturns401() throws Exception {
        mockMvc.perform(get("/api/student/profiles/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    void wrongRoleReturns403() throws Exception {
        long student = insertUser("http_student", "STUDENT");

        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", tokenFor(student)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(403));
    }

    @Test
    void missingResourceReturns404() throws Exception {
        long companyUser = insertUser("http_company", "COMPANY");
        insertCompany(companyUser, "APPROVED");

        mockMvc.perform(get("/api/jobs/999999")
                        .header("Authorization", tokenFor(companyUser)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(404));
    }

    @Test
    void typeMismatchReturns400() throws Exception {
        long companyUser = insertUser("http_badparam", "COMPANY");

        mockMvc.perform(get("/api/jobs/not-a-number")
                        .header("Authorization", tokenFor(companyUser)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(400));
    }

    @Test
    void dataIntegrityViolationReturns409WithoutDatabaseDetails() {
        GlobalExceptionHandler handler = new GlobalExceptionHandler();
        ResponseEntity<Result<Void>> response = handler.handleDataIntegrityViolationException(
                new DataIntegrityViolationException(
                        "Duplicate entry 'alice' for key 'user_account.uk_user_account_username'"));

        assertEquals(409, response.getStatusCode().value());
        String message = response.getBody().getMessage();
        assertFalse(message.contains("Duplicate"), "响应不应包含数据库原文: " + message);
        assertFalse(message.contains("uk_user_account_username"), "响应不应包含约束名: " + message);
        assertFalse(message.contains("user_account"), "响应不应包含表名: " + message);
    }

    @Test
    void unexpectedExceptionReturns500WithoutInternalMessage() {
        GlobalExceptionHandler handler = new GlobalExceptionHandler();
        ResponseEntity<Result<Void>> response = handler.handleException(
                new RuntimeException("SQL syntax error near user_account.password"));

        assertEquals(500, response.getStatusCode().value());
        String message = response.getBody().getMessage();
        assertFalse(message.contains("SQL"), "响应不应包含内部错误: " + message);
        assertFalse(message.contains("password"), "响应不应包含内部错误: " + message);
    }
}
