package ma.infraguard.audit;

import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

@Configuration(proxyBeanMethods=false)
@EnableWebSocket
@EnableScheduling
class SupervisionWebSocketConfiguration implements WebSocketConfigurer {
    private final LiveAlertSocket handler;
    SupervisionWebSocketConfiguration(LiveAlertSocket handler){this.handler=handler;}
    @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry registry){
        registry.addHandler(handler,"/api/v1/supervision/alerts/live");
    }
}
