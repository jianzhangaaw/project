package com.recruit_resume;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/**
 * 上下文冒烟测试：使用 H2 内存库（test profile），不需要本机 MySQL。
 */
@SpringBootTest
@ActiveProfiles("test")
class RecruitResumeApplicationTests {

    @Test
    void contextLoads() {
    }

}
