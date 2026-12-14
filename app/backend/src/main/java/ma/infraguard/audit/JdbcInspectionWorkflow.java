package ma.infraguard.audit;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Supplier;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import static ma.infraguard.audit.InspectionLifecycle.*;

/** Internal command boundary, not an HTTP endpoint. Callers must verify resource access. */
@Service
public class JdbcInspectionWorkflow {
    private final JdbcTemplate jdbc;
    private final Clock clock = Clock.systemUTC();

    public JdbcInspectionWorkflow(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    public record Command(UUID operationId, long baseRevision, Action action, String reason) {
        public Command {
            Objects.requireNonNull(operationId);
            Objects.requireNonNull(action);
            if (baseRevision < 0) throw new IllegalArgumentException("Negative base revision");
            reason = reason == null ? null : reason.strip();
            if (reason != null && reason.length() > 2000) throw new IllegalArgumentException("Reason exceeds 2000 characters");
        }
    }

    public static final class MissionNotFound extends RuntimeException {}
    public static final class OperationIdConflict extends RuntimeException {}

    /**
     * Serializes transitions for a single mission and stores an immutable receipt.
     * The evidence supplier must read trusted database state, in this transaction.
     * When evidence is implemented, writes to evidence must use the same mission lock.
     */
    @Transactional
    public Decision execute(UUID missionId, Command command, Actor actor, Supplier<Evidence> evidence) {
        Objects.requireNonNull(missionId);
        Objects.requireNonNull(command);
        Objects.requireNonNull(actor);
        var states = jdbc.query(
                "select id, inspector_id, status, revision from audit_mission where id = ? for update",
                (rs, row) -> new State(rs.getObject("id", UUID.class),
                        rs.getObject("inspector_id", UUID.class), Status.valueOf(rs.getString("status")),
                        rs.getLong("revision")), missionId);
        if (states.isEmpty()) throw new MissionNotFound();
        State current = states.getFirst();

        boolean fieldAction = command.action() == Action.START || command.action() == Action.SUBMIT;
        if (fieldAction ? actor.role() != Role.INSPECTOR || !current.inspectorId().equals(actor.id())
                        : actor.role() != Role.SUPERVISOR) throw new Rejected(Rejection.FORBIDDEN);

        var previous = jdbc.query("""
                select base_revision, revision, inspector_id, actor_id, action, resulting_status, decided_at, reason
                from audit_decision where mission_id = ? and operation_id = ?
                """, (rs, row) -> new Receipt(rs.getLong("base_revision"),
                new Decision(new State(missionId, rs.getObject("inspector_id", UUID.class),
                        Status.valueOf(rs.getString("resulting_status")), rs.getLong("revision")),
                        Action.valueOf(rs.getString("action")), rs.getObject("actor_id", UUID.class),
                        rs.getObject("decided_at", OffsetDateTime.class).toInstant(), rs.getString("reason"))),
                missionId, command.operationId());
        if (!previous.isEmpty()) {
            Receipt receipt = previous.getFirst();
            Decision decision = receipt.decision();
            if (receipt.baseRevision() != command.baseRevision() || decision.action() != command.action()
                    || !decision.actorId().equals(actor.id()) || !Objects.equals(decision.reason(), command.reason())) {
                throw new OperationIdConflict();
            }
            return decision;
        }
        if (current.revision() != command.baseRevision()) throw new Rejected(Rejection.STALE_REVISION);

        Evidence checked = command.action() == Action.SUBMIT && evidence != null ? evidence.get() : null;
        Decision decision = apply(current, command.baseRevision(), command.action(), actor, checked,
                command.reason(), clock.instant().truncatedTo(java.time.temporal.ChronoUnit.MICROS));
        State next = decision.state();
        jdbc.update("update audit_mission set status = ?, revision = ? where id = ?",
                next.status().name(), next.revision(), missionId);
        jdbc.update("""
                insert into audit_decision (mission_id, operation_id, base_revision, revision,
                    actor_id, inspector_id, action, resulting_status, decided_at, reason)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, missionId, command.operationId(), command.baseRevision(), next.revision(), actor.id(),
                next.inspectorId(), decision.action().name(), next.status().name(),
                OffsetDateTime.ofInstant(decision.at(), ZoneOffset.UTC), decision.reason());
        return decision;
    }

    private record Receipt(long baseRevision, Decision decision) {}
}
