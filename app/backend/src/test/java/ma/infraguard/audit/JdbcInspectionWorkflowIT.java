package ma.infraguard.audit;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

import static ma.infraguard.audit.InspectionLifecycle.*;
import static ma.infraguard.audit.JdbcInspectionWorkflow.*;
import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
@EnabledIfEnvironmentVariable(named = "INFRAGUARD_RUN_DB_TESTS", matches = "true")
class JdbcInspectionWorkflowIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired JdbcInspectionWorkflow workflow;

    @Test
    @Transactional
    void originalReceiptSurvivesRetriesAndLaterDecisions() throws Exception {
        String schema = "audit_it_" + UUID.randomUUID().toString().replace("-", "");
        jdbc.execute("create schema " + schema);
        jdbc.execute("set local search_path = " + schema);
        jdbc.execute(new ClassPathResource("db/migration/V001__audit_lifecycle.sql")
                .getContentAsString(StandardCharsets.UTF_8));
        UUID mission = UUID.randomUUID();
        Actor inspector = new Actor(UUID.randomUUID(), Role.INSPECTOR);
        Actor supervisor = new Actor(UUID.randomUUID(), Role.SUPERVISOR);
        jdbc.update("insert into audit_mission(id, inspector_id) values (?, ?)", mission, inspector.id());

        Command start = new Command(UUID.randomUUID(), 0, Action.START, null);
        Decision first = workflow.execute(mission, start, inspector, null);
        assertEquals(Status.IN_PROGRESS, first.state().status());
        Command submit = new Command(UUID.randomUUID(), 1, Action.SUBMIT, null);
        Decision submitted = workflow.execute(mission, submit, inspector, () -> new Evidence(true, true));
        assertEquals(Status.PENDING_REVIEW, submitted.state().status());
        workflow.execute(mission, new Command(UUID.randomUUID(), 2, Action.APPROVE, null), supervisor, null);

        assertEquals(first, workflow.execute(mission, start, inspector, null));
        assertEquals(submitted, workflow.execute(mission, submit, inspector, () -> fail("Replay must not recompute evidence")));
        assertEquals(3L, jdbc.queryForObject("select count(*) from audit_decision", Long.class));
        assertEquals("APPROVED", jdbc.queryForObject("select status from audit_mission", String.class));
        assertThrows(OperationIdConflict.class, () -> workflow.execute(mission,
                new Command(start.operationId(), 0, Action.START, "changed"), inspector, null));
    }
}