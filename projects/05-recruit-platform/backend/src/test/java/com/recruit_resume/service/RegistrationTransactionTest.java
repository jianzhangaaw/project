package com.recruit_resume.service;

import com.recruit_resume.dto.RegisterRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * P1-6：学生注册的「账号 + 档案」必须是一个事务。
 *
 * <p>用 H2 真实数据库验证回滚，不用 Mockito 断言注解是否存在：
 * 档案写入抛异常后，user_account 里不能留下半完成的账号。
 */
@SpringBootTest
@ActiveProfiles("test")
class RegistrationTransactionTest {

    @Autowired
    private AuthService authService;

    @Autowired
    private JdbcTemplate jdbc;

    @MockBean
    private StudentProfileService studentProfileService;

    @BeforeEach
    void clean() {
        jdbc.update("DELETE FROM student_profile");
        jdbc.update("DELETE FROM user_account");
    }

    @Test
    void accountIsRolledBackWhenProfileInsertFails() {
        when(studentProfileService.save(any())).thenThrow(new IllegalStateException("profile insert failed"));

        RegisterRequest request = new RegisterRequest();
        request.setUsername("rollback_student");
        request.setPassword("password123");
        request.setRole("STUDENT");

        assertThrows(IllegalStateException.class, () -> authService.register(request));

        int accounts = jdbc.queryForObject(
                "SELECT COUNT(*) FROM user_account WHERE username = ?", Integer.class, "rollback_student");
        assertEquals(0, accounts, "档案写入失败时账号必须回滚");
    }
}
