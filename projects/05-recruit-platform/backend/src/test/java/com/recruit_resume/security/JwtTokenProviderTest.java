package com.recruit_resume.security;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * P0-2：JWT 密钥强度与默认值校验。
 *
 * <p>修复前 application.yml 自带公开默认密钥，构造器直接使用它签发 token，
 * 漏配 JWT_SECRET 的部署等于把 ADMIN 签发权公开。
 */
class JwtTokenProviderTest {

    private static final String PUBLISHED_DEFAULT =
            "local-dev-secret-please-change-in-production-32bytes";

    @Test
    void blankSecretIsRejected() {
        assertThrows(IllegalStateException.class, () -> new JwtTokenProvider("", 7200));
    }

    @Test
    void publishedDefaultSecretIsRejected() {
        assertThrows(IllegalStateException.class, () -> new JwtTokenProvider(PUBLISHED_DEFAULT, 7200));
    }

    @Test
    void tooShortSecretIsRejected() {
        assertThrows(IllegalStateException.class, () -> new JwtTokenProvider("too-short", 7200));
    }

    @Test
    void strongSecretIsAccepted() {
        assertDoesNotThrow(() -> new JwtTokenProvider(
                "a-strong-test-secret-0123456789abcdef0123456789", 7200));
    }
}
