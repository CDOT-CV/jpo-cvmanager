package us.dot.its.jpo.ode.api.controllers.users;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

import java.util.List;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import jakarta.validation.Valid;
import us.dot.its.jpo.ode.api.emails.UnsubscribeTokenGenerator;
import us.dot.its.jpo.ode.api.models.emails.UserEmailNotificationDto;
import us.dot.its.jpo.ode.api.models.emails.EmailSubscriptionGetResponse;
import us.dot.its.jpo.ode.api.services.EmailService;

import org.springframework.web.bind.annotation.RequestBody;

@Slf4j
@RestController
@ConditionalOnProperty(name = "enable.api", havingValue = "true", matchIfMissing = false)
@ApiResponses(value = {
        @ApiResponse(responseCode = "403", description = "Invalid or expired token"),
        @ApiResponse(responseCode = "500", description = "Internal Server Error")
})
@RequestMapping("/users/unsubscribe")
@RequiredArgsConstructor
public class UnsubscribeController {
    private final EmailService emailService;
    private final UnsubscribeTokenGenerator unsubscribeTokenGenerator;

    @GetMapping(value = "/email-subscriptions", produces = "application/json")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "400", description = "Invalid message body"),
    })
    public EmailSubscriptionGetResponse getEmailSubscriptions(
            @RequestHeader("Authorization") String authorization) {
        String token = extractToken(authorization);
        String userEmail = unsubscribeTokenGenerator.parseAndValidateToken(token);
        if (userEmail == null) {
            throw new AccessDeniedException("Invalid or expired token");
        }

        boolean isSuperUser = emailService.isSuperUser(userEmail);
        List<UserEmailNotificationDto> subscriptions = emailService.getAllEmailSubscriptionOptionsForUser(userEmail,
                emailService.getOrgRolesForUser(userEmail, isSuperUser), isSuperUser);
        return new EmailSubscriptionGetResponse(subscriptions, userEmail);
    }

    @Operation(summary = "Update email subscription preferences", description = "Update the user's email subscription preferences")
    @PostMapping(value = "/email-subscriptions", produces = "application/json")
    @ApiResponses(value = {
            @ApiResponse(responseCode = "200", description = "Success"),
            @ApiResponse(responseCode = "400", description = "Invalid message body"),
    })
    public void updateEmailSubscriptions(
            @RequestHeader("Authorization") String authorization,
            @Valid @RequestBody List<UserEmailNotificationDto> requestedSubscriptions) {
        String token = extractToken(authorization);
        String userEmail = unsubscribeTokenGenerator.parseAndValidateToken(token);
        if (userEmail == null) {
            throw new AccessDeniedException("Invalid or expired token");
        }

        boolean isSuperUser = emailService.isSuperUser(userEmail);
        emailService.updateEmailSubscriptions(userEmail, emailService.getOrgRolesForUser(userEmail, isSuperUser),
                isSuperUser, requestedSubscriptions);
    }

    private String extractToken(String authorization) {
        if (authorization == null || authorization.isBlank()) {
            throw new AccessDeniedException("Invalid or expired token");
        }

        if (authorization.regionMatches(true, 0, "Bearer ", 0, 7)) {
            return authorization.substring(7).trim();
        }

        if (authorization.regionMatches(true, 0, "Token ", 0, 6)) {
            return authorization.substring(6).trim();
        }

        return authorization.trim();
    }
}