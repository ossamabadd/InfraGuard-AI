package ma.infraguard.audit;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

import static ma.infraguard.audit.InspectionLifecycle.*;
import static org.junit.jupiter.api.Assertions.*;

class InspectionLifecycleTest {
    private final Actor inspector = new Actor(UUID.randomUUID(), Role.INSPECTOR);
    private final Actor supervisor = new Actor(UUID.randomUUID(), Role.SUPERVISOR);
    private final State assigned = new State(UUID.randomUUID(), inspector.id(), Status.ASSIGNED, 0);
    private final Evidence ready = new Evidence(true, true);
    private final Instant now = Instant.parse("2026-11-16T09:00:00Z");

    @Test void approvalCannotBeOverwrittenByAnOldOrFreshMobileCopy() {
        State started = apply(assigned, 0, Action.START, inspector, null, null, now).state();
        State submitted = apply(started, 1, Action.SUBMIT, inspector, ready, null, now).state();
        Decision approved = apply(submitted, 2, Action.APPROVE, supervisor, null, null, now);
        assertEquals(Status.APPROVED, approved.state().status());
        assertEquals(3, approved.state().revision());
        assertEquals(supervisor.id(), approved.actorId());
        assertEquals(now, approved.at());
        assertEquals(Rejection.STALE_REVISION, assertThrows(Rejected.class,
                () -> apply(approved.state(), 1, Action.SUBMIT, inspector, ready, null, now)).kind());
        assertEquals(Rejection.INVALID_TRANSITION, assertThrows(Rejected.class,
                () -> apply(approved.state(), 3, Action.SUBMIT, inspector, ready, null, now)).kind());
    }

    @Test void submissionRequiresControlsAndAcceptedMedia() {
        State started = apply(assigned, 0, Action.START, inspector, null, null, now).state();
        for (Evidence incomplete : new Evidence[]{new Evidence(true, false), new Evidence(false, true), null}) {
            assertEquals(Rejection.INCOMPLETE_EVIDENCE, assertThrows(Rejected.class,
                    () -> apply(started, 1, Action.SUBMIT, inspector, incomplete, null, now)).kind());
        }
    }

    @Test void correctionRequiresReasonAndInspectionCanBeReopened() {
        State started = apply(assigned, 0, Action.START, inspector, null, null, now).state();
        State pending = apply(started, 1, Action.SUBMIT, inspector, ready, null, now).state();
        assertEquals(Rejection.REASON_REQUIRED, assertThrows(Rejected.class,
                () -> apply(pending, 2, Action.REQUEST_CORRECTION, supervisor, null, " ", now)).kind());
        Decision correction = apply(pending, 2, Action.REQUEST_CORRECTION, supervisor, null, " Add photo ", now);
        assertEquals(Status.CORRECTION_REQUIRED, correction.state().status());
        assertEquals("Add photo", correction.reason());
        assertEquals(Status.IN_PROGRESS,
                apply(correction.state(), 3, Action.START, inspector, null, null, now).state().status());
    }

    @Test void permissionsAndCancellationAreChecked() {
        Actor otherInspector = new Actor(UUID.randomUUID(), Role.INSPECTOR);
        assertEquals(Rejection.FORBIDDEN, assertThrows(Rejected.class,
                () -> apply(assigned, 0, Action.START, otherInspector, null, null, now)).kind());
        assertEquals(Rejection.FORBIDDEN, assertThrows(Rejected.class,
                () -> apply(assigned, 0, Action.CANCEL, inspector, null, null, now)).kind());
        assertEquals(Status.CANCELLED, apply(assigned, 0, Action.CANCEL, supervisor, null, null, now).state().status());
        State started = apply(assigned, 0, Action.START, inspector, null, null, now).state();
        assertEquals(Rejection.INVALID_TRANSITION, assertThrows(Rejected.class,
                () -> apply(started, 1, Action.CANCEL, supervisor, null, null, now)).kind());
    }
}
