package com.recruit_resume.security;

import com.recruit_resume.support.SecurityIntegrationTestSupport;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

/**
 * P0-2 / P0-3：token 校验与账号状态实时生效。
 *
 * <p>修复前：拦截器完全信任 token 里的 userId/role，禁用账号后旧 token 仍可用，
 * 角色降权后旧 token 仍保留原权限；token 也不校验 issuer/audience。
 */
class JwtSecurityTest extends SecurityIntegrationTestSupport {

    @Value("${jwt.secret}")
    private String jwtSecret;

    @Value("${jwt.issuer}")
    private String jwtIssuer;

    @Value("${jwt.audience}")
    private String jwtAudience;

    @Test
    void disabledAccountTokenIsRejectedImmediately() throws Exception {
        long userId = insertUser("disabled_student", "STUDENT");
        String token = tokenFor(userId);
        jdbc.update("UPDATE user_account SET status = 'DISABLED' WHERE id = ?", userId);

        mockMvc.perform(get("/api/student/profiles/me")
                        .header("Authorization", token))
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    void roleDowngradeTakesEffectImmediately() throws Exception {
        long userId = insertUser("demoted_admin", "ADMIN");
        String token = tokenFor(userId);
        jdbc.update("UPDATE user_account SET role = 'STUDENT' WHERE id = ?", userId);

        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", token))
                .andExpect(jsonPath("$.code").value(403));
    }

    @Test
    void forgedSignatureIsRejected() throws Exception {
        long userId = insertUser("forged_user", "STUDENT");
        SecretKey otherKey = Keys.hmacShaKeyFor(
                "another-secret-0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.UTF_8));
        String forged = Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("username", "forged_user")
                .claim("role", "ADMIN")
                .issuer(jwtIssuer)
                .audience().add(jwtAudience).and()
                .issuedAt(Date.from(Instant.now()))
                .expiration(Date.from(Instant.now().plusSeconds(3600)))
                .signWith(otherKey)
                .compact();

        mockMvc.perform(get("/api/admin/users")
                        .header("Authorization", "Bearer " + forged))
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    void tokenWithWrongIssuerIsRejected() throws Exception {
        long userId = insertUser("wrong_issuer", "STUDENT");
        String token = manualToken(userId, "wrong-issuer", jwtAudience);

        mockMvc.perform(get("/api/student/profiles/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    void tokenWithWrongAudienceIsRejected() throws Exception {
        long userId = insertUser("wrong_audience", "STUDENT");
        String token = manualToken(userId, jwtIssuer, "wrong-audience");

        mockMvc.perform(get("/api/student/profiles/me")
                        .header("Authorization", "Bearer " + token))
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    void validTokenStillWorks() throws Exception {
        long userId = insertUser("valid_student", "STUDENT");
        insertStudentProfile(userId);

        mockMvc.perform(get("/api/student/profiles/me")
                        .header("Authorization", tokenFor(userId)))
                .andExpect(jsonPath("$.code").value(200));
    }

    private String manualToken(long userId, String issuer, String audience) {
        SecretKey key = Keys.hmacShaKeyFor(jwtSecret.getBytes(StandardCharsets.UTF_8));
        return Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("username", "manual")
                .claim("role", "STUDENT")
                .issuer(issuer)
                .audience().add(audience).and()
                .issuedAt(Date.from(Instant.now()))
                .expiration(Date.from(Instant.now().plusSeconds(3600)))
                .signWith(key)
                .compact();
    }
}
