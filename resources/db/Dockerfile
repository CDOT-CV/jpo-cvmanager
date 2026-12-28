# This image includes HttpClient 5.6.4, which fixes CVE-2026-71290.
FROM flyway/flyway:13.15.0-alpine@sha256:56ecd1448d433845255ef64c7f467bc549c6ede036dcdd25761e8b1f6598662d

# Create a non-root user to run Flyway migrations
RUN addgroup -S flyway && adduser -S -G flyway flyway \
    && mkdir -p /flyway/sql /flyway/conf \
    && chown -R flyway:flyway /flyway

# Copy only versioned migrations (V prefix).
# R__sample_data.sql is intentionally excluded — it is dev-only seed data.
COPY migration/V*.sql /flyway/sql/
COPY flyway.toml /flyway/conf/flyway.toml

USER flyway
