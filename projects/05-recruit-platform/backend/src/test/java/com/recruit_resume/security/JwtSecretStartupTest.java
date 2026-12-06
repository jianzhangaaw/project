package com.recruit_resume.security;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * P0-2：生产配置缺密钥、或仍使用公开默认密钥时，Spring 上下文启动必须失败。
 */
class JwtSecretStartupTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(JwtOnlyConfig.class);

    @Test
    void missingSecretFailsStartup() {
        runner.withPropertyValues(
                        "jwt.secret=",
                        "jwt.expire-seconds=7200",
                        "jwt.issuer=test-issuer",
                        "jwt.audience=test-audience")
                .run(context -> assertThat(context).hasFailed());
    }

    @Test
    void publishedDefaultSecretFailsStartup() {
        runner.withPropertyValues(
                        "jwt.secret=" + JwtTokenProvider.PUBLISHED_DEFAULT_SECRET,
                        "jwt.expire-seconds=7200",
                        "jwt.issuer=test-issuer",
                        "jwt.audience=test-audience")
                .run(context -> assertThat(context).hasFailed());
    }

    @Test
    void strongSecretStartsContext() {
        runner.withPropertyValues(
                        "jwt.secret=strong-test-secret-0123456789abcdef0123456789",
                        "jwt.expire-seconds=7200",
                        "jwt.issuer=test-issuer",
                        "jwt.audience=test-audience")
                .run(context -> assertThat(context).hasNotFailed());
    }

    @Configuration
    static class JwtOnlyConfig {
        @Bean
        JwtTokenProvider jwtTokenProvider(
                @Value("${jwt.secret:}") String secret,
                @Value("${jwt.expire-seconds:7200}") long expireSeconds,
                @Value("${jwt.issuer:test-issuer}") String issuer,
                @Value("${jwt.audience:test-audience}") String audience
        ) {
            return new JwtTokenProvider(secret, expireSeconds, issuer, audience);
        }
    }
}
