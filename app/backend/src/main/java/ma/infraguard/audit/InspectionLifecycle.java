package ma.infraguard.audit;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** The server's inspection state machine. A locally queued submission is not a server state. */
public final class InspectionLifecycle {
    private InspectionLifecycle() {}

    public enum Status { ASSIGNED, IN_PROGRESS, PENDING_REVIEW, CORRECTION_REQUIRED, APPROVED, CANCELLED }
    public enum Action { START, SUBMIT, REQUEST_CORRECTION, APPROVE, CANCEL }
    public enum Role { INSPECTOR, SUPERVISOR }
    public enum Rejection { FORBIDDEN, STALE_REVISION, INVALID_TRANSITION, INCOMPLETE_EVIDENCE, REASON_REQUIRED }

    public record Actor(UUID id, Role role) {
        public Actor { Objects.requireNonNull(id); Objects.requireNonNull(role); }
    }

    public record State(UUID missionId, UUID inspectorId, Status status, long revision) {
        public State {
            Objects.requireNonNull(missionId);
            Objects.requireNonNull(inspectorId);
            Objects.requireNonNull(status);
            if (revision < 0) throw new IllegalArgumentException("Negative revision");
        }
    }

    /** Completeness must be derived from persisted controls and accepted media, never client flags. */
    public record Evidence(boolean requiredControlsRecorded, boolean requiredMediaAccepted) {}
    public record Decision(State state, Action action, UUID actorId, Instant at, String reason) {}

    public static final class Rejected extends RuntimeException {
        private final Rejection kind;
        public Rejected(Rejection kind) { super(kind.name()); this.kind = kind; }
        public Rejection kind() { return kind; }
    }

    public static Decision apply(State current, long expectedRevision, Action action,
                                 Actor actor, Evidence evidence, String reason, Instant now) {
        Objects.requireNonNull(current);
        Objects.requireNonNull(action);
        Objects.requireNonNull(actor);
        Objects.requireNonNull(now);
        boolean fieldAction = action == Action.START || action == Action.SUBMIT;
        if (fieldAction ? actor.role() != Role.INSPECTOR || !current.inspectorId().equals(actor.id())
                        : actor.role() != Role.SUPERVISOR) {
            throw new Rejected(Rejection.FORBIDDEN);
        }
        if (current.revision() != expectedRevision) throw new Rejected(Rejection.STALE_REVISION);
        Status next = switch (action) {
            case START -> {
                requireStatus(current, Status.ASSIGNED, Status.CORRECTION_REQUIRED);
                yield Status.IN_PROGRESS;
            }
            case SUBMIT -> {
                requireStatus(current, Status.IN_PROGRESS);
                if (evidence == null || !evidence.requiredControlsRecorded() || !evidence.requiredMediaAccepted()) {
                    throw new Rejected(Rejection.INCOMPLETE_EVIDENCE);
                }
                yield Status.PENDING_REVIEW;
            }
            case REQUEST_CORRECTION -> {
                requireStatus(current, Status.PENDING_REVIEW);
                if (reason == null || reason.isBlank()) throw new Rejected(Rejection.REASON_REQUIRED);
                yield Status.CORRECTION_REQUIRED;
            }
            case APPROVE -> {
                requireStatus(current, Status.PENDING_REVIEW);
                yield Status.APPROVED;
            }
            case CANCEL -> {
                requireStatus(current, Status.ASSIGNED);
                yield Status.CANCELLED;
            }
        };
        return new Decision(new State(current.missionId(), current.inspectorId(), next,
                Math.incrementExact(current.revision())), action, actor.id(), now, reason == null ? null : reason.strip());
    }

    private static void requireStatus(State current, Status... allowed) {
        for (Status candidate : allowed) if (current.status() == candidate) return;
        throw new Rejected(Rejection.INVALID_TRANSITION);
    }
}
