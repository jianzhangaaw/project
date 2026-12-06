package com.recruit_resume.security;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

/**
 * JWT 签发与解析。
 *
 * <p>P0-2：不再接受「配置里写死的公开默认密钥」。密钥缺失、等于历史默认值、
 * 或长度不足 32 字节时，应用启动即失败，而不是带着一个公开密钥上线。
 * 同时校验 issuer / audience，避免同一密钥签给其他用途的 token 被当作本系统 token 使用。
 */
@Component
public class JwtTokenProvider {

    /**
     * 旧 application.yml 里的公开默认值。保留常量只用于「启动时拒绝它」。
     */
    public static final String PUBLISHED_DEFAULT_SECRET =
            "local-dev-secret-please-change-in-production-32bytes";

    private static final int MIN_SECRET_BYTES = 32;

    private final SecretKey secretKey;
    private final long expireSeconds;
    private final String issuer;
    private final String audience;

    /**
     * 仅用于单元测试/工具调用的简化构造器；issuer/audience 使用默认值。
     * Spring 注入走下面的四参数构造器。
     */
    public JwtTokenProvider(String secret, long expireSeconds) {
        this(secret, expireSeconds, "recruit-resume", "recruit-resume-client");
    }

    @Autowired
    public JwtTokenProvider(
            @Value("${jwt.secret:}") String secret,
            @Value("${jwt.expire-seconds}") long expireSeconds,
            @Value("${jwt.issuer:recruit-resume}") String issuer,
            @Value("${jwt.audience:recruit-resume-client}") String audience
    ) {
        String normalized = secret == null ? "" : secret.trim();
        if (!StringUtils.hasText(normalized)) {
            throw new IllegalStateException(
                    "JWT_SECRET 未配置：必须提供至少 32 字节的随机密钥（生产环境不要使用默认值）");
        }
        if (PUBLISHED_DEFAULT_SECRET.equals(normalized)) {
            throw new IllegalStateException(
                    "JWT_SECRET 使用了公开的历史默认值，任何人都能伪造 token；请改用随机密钥");
        }
        if (normalized.getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES) {
            throw new IllegalStateException(
                    "JWT_SECRET 长度不足 " + MIN_SECRET_BYTES + " 字节，无法满足 HS256 安全要求");
        }
        if (!StringUtils.hasText(issuer) || !StringUtils.hasText(audience)) {
            throw new IllegalStateException("jwt.issuer 与 jwt.audience 不能为空");
        }
        this.secretKey = Keys.hmacShaKeyFor(normalized.getBytes(StandardCharsets.UTF_8));
        this.expireSeconds = expireSeconds;
        this.issuer = issuer;
        this.audience = audience;
    }

    public String createToken(Long userId, String username, String role) {
        Instant now = Instant.now();
        return Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("username", username)
                .claim("role", role)
                .issuer(issuer)
                .audience().add(audience).and()
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plusSeconds(expireSeconds)))
                .signWith(secretKey)
                .compact();
    }

    public CurrentUser parseToken(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(secretKey)
                .requireIssuer(issuer)
                .requireAudience(audience)
                .build()
                .parseSignedClaims(token)
                .getPayload();
        Long userId = Long.valueOf(claims.getSubject());
        String username = claims.get("username", String.class);
        String role = claims.get("role", String.class);
        return new CurrentUser(userId, username, role);
    }
}
