package com.recruit_resume.security;

import com.recruit_resume.common.BusinessException;
import com.recruit_resume.common.ResultCode;
import com.recruit_resume.entity.UserAccount;
import com.recruit_resume.service.UserAccountService;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.HandlerInterceptor;

@Slf4j
@Component
public class JwtAuthInterceptor implements HandlerInterceptor {

    private static final String BEARER_PREFIX = "Bearer ";

    private final JwtTokenProvider jwtTokenProvider;
    private final UserAccountService userAccountService;

    public JwtAuthInterceptor(JwtTokenProvider jwtTokenProvider, UserAccountService userAccountService) {
        this.jwtTokenProvider = jwtTokenProvider;
        this.userAccountService = userAccountService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (HttpMethod.OPTIONS.matches(request.getMethod())) {
            return true;
        }

        log.debug("认证检查: {} {}", request.getMethod(), request.getRequestURI());
        CurrentUser currentUser = parseCurrentUser(request);
        CurrentUserContext.set(currentUser);
        checkRoleAccess(request.getRequestURI(), currentUser);
        return true;
    }

    @Override
    public void afterCompletion(
            HttpServletRequest request,
            HttpServletResponse response,
            Object handler,
            Exception ex
    ) {
        CurrentUserContext.clear();
    }

    /**
     * 解析 token 后必须以数据库里的账号状态为准：
     * 禁用账号立即失效，角色以数据库当前值为准（降权后旧 token 不再保留 ADMIN 权限）。
     *
     * <p>代价是每个已认证请求多一次主键查询；这是交接里明确选择的「简单方案」，
     * 换取撤销即时生效，不依赖无状态的长期缓存。
     */
    private CurrentUser parseCurrentUser(HttpServletRequest request) {
        String authorization = request.getHeader("Authorization");
        if (!StringUtils.hasText(authorization) || !authorization.startsWith(BEARER_PREFIX)) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        String token = authorization.substring(BEARER_PREFIX.length()).trim();
        if (!StringUtils.hasText(token)) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        CurrentUser tokenUser;
        try {
            tokenUser = jwtTokenProvider.parseToken(token);
        } catch (JwtException | IllegalArgumentException ex) {
            log.warn("JWT认证失败 {} {}: {}", request.getMethod(), request.getRequestURI(), ex.getMessage());
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }

        UserAccount account = userAccountService.getById(tokenUser.getUserId());
        if (account == null || !"ENABLED".equals(account.getStatus())) {
            log.warn("JWT对应的账号不存在或已被禁用: userId={}", tokenUser.getUserId());
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        return new CurrentUser(account.getId(), account.getUsername(), account.getRole());
    }

    private void checkRoleAccess(String uri, CurrentUser currentUser) {
        if (uri.startsWith("/api/admin/") && !"ADMIN".equals(currentUser.getRole())) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
        if (uri.startsWith("/api/student/") && !"STUDENT".equals(currentUser.getRole())) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
        if (uri.startsWith("/api/company/") && !"COMPANY".equals(currentUser.getRole())) {
            throw new BusinessException(ResultCode.FORBIDDEN);
        }
    }
}
