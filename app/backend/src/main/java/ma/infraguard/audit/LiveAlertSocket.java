package ma.infraguard.audit;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.ObjectMapper;

@Component
class LiveAlertSocket extends TextWebSocketHandler {
    private record Grant(UUID subject,Instant claimBefore,Instant tokenExpiry) {}
    private static final int LIMIT=160;
    private static final String PATH_ID="infraguard-alerts";
    private static final class Connection {
        final WebSocketSession socket;
        final Instant deadline=Instant.now().plusSeconds(8);
        volatile Grant grant;
        List<SupervisionApi.Alert> last;
        Connection(WebSocketSession socket){
            this.socket=new ConcurrentWebSocketSessionDecorator(socket,2000,131072);
        }
    }
    private final SupervisionApi.Feed feed;
    private final ObjectMapper mapper;
    private final ConcurrentHashMap<String,Grant> tickets=new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String,Connection> sessions=new ConcurrentHashMap<>();

    LiveAlertSocket(SupervisionApi.Feed feed,ObjectMapper mapper){this.feed=feed;this.mapper=mapper;}
    synchronized String issue(UUID subject,Instant expiry){
        expireTickets(Instant.now());
        tickets.entrySet().removeIf(t->t.getValue().subject.equals(subject));
        if(tickets.size()>=LIMIT)throw MissionApi.problem(HttpStatus.TOO_MANY_REQUESTS,PATH_ID);
        String key=UUID.randomUUID().toString();
        tickets.put(key,new Grant(subject,Instant.now().plusSeconds(12),expiry));
        return key;
    }

    @Override public void afterConnectionEstablished(WebSocketSession session) throws IOException {
        session.setTextMessageSizeLimit(128);
        synchronized(sessions){
            if(sessions.size()>=LIMIT){session.close(CloseStatus.POLICY_VIOLATION);return;}
            sessions.put(session.getId(),new Connection(session));
        }
    }
    @Override protected void handleTextMessage(WebSocketSession session,TextMessage message) throws IOException {
        Connection c=sessions.get(session.getId());
        Instant now=Instant.now();
        if(c==null){session.close(CloseStatus.POLICY_VIOLATION);return;}
        synchronized(c){
            Grant g=c.grant==null?tickets.remove(message.getPayload()):null;
            if(g==null||!now.isBefore(c.deadline)||!now.isBefore(g.claimBefore)||!now.isBefore(g.tokenExpiry)){
                end(c,CloseStatus.POLICY_VIOLATION);return;
            }
            c.grant=g;
            send(c);
        }
    }
    @Override public void afterConnectionClosed(WebSocketSession session,CloseStatus status){sessions.remove(session.getId());}
    @Override public void handleTransportError(WebSocketSession session,Throwable failure) {
        Connection c=sessions.get(session.getId());if(c!=null)end(c,CloseStatus.SERVER_ERROR);
    }

    @Scheduled(fixedDelayString="${infraguard.alerts.delay-ms:3000}")
    public void refresh(){
        Instant now=Instant.now();expireTickets(now);
        for(Connection c:sessions.values())synchronized(c){
            Grant grant=c.grant;
            if(grant==null){if(!now.isBefore(c.deadline))end(c,CloseStatus.POLICY_VIOLATION);}
            else if(!now.isBefore(grant.tokenExpiry))end(c,CloseStatus.POLICY_VIOLATION);
            else send(c);
        }
    }
    private void send(Connection c){
        if(!c.socket.isOpen()){sessions.remove(c.socket.getId());return;}
        try {
            var current=feed.read(c.grant.subject);
            if(!current.equals(c.last)){
                c.socket.sendMessage(new TextMessage(mapper.writeValueAsString(current)));
                c.last=current;
            }else c.socket.sendMessage(new TextMessage("heartbeat"));
        }catch(Exception e){end(c,CloseStatus.SERVER_ERROR);}
    }
    private void expireTickets(Instant now){tickets.entrySet().removeIf(t->!now.isBefore(t.getValue().claimBefore));}
    private void end(Connection c,CloseStatus status){
        sessions.remove(c.socket.getId());try{c.socket.close(status);}catch(IOException ignored){}
    }
}
