# InfraGuard

InfraGuard connects field technicians, technical supervisors and account administrators. The Expo app saves inspections, photos and repair reports in WatermelonDB on SQLite. The web portal supports planning, review, manual anomaly validation, corrective work and reporting.

## Automatic sync

1. Configure the API and Keycloak in [the mobile environment](app/frontend/mobile/.env.example) and rebuild the native app. Both HTTPS endpoints must be reachable from Wi-Fi and mobile data. See the [setup guide](Documentation/LOCAL_SETUP.md) for server and site permissions.
2. For assigned work, sign in under **Mes tournées**. Wait for **Disponible hors ligne** before leaving coverage. For the separate local notebook, use **Envois → Lier le portail** once and choose a site. The browser shows those imports in **Dossiers Expo**.
3. Finish the inspection or repair offline. The app retries when connectivity returns or the app becomes active again. Pending operations and proofs survive a restart. Only a server receipt confirms delivery.

For assigned work on a personal device, enable **Envois après fermeture** during sign-in to allow background uploads. The linked notebook also supports scheduled transfers. [Android and iOS control the timing](https://docs.expo.dev/versions/latest/sdk/background-task/). Expo Go supports the local notebook and foreground transfers. See the [mobile guide](app/frontend/mobile/README.md) and [design notes](Conception/README.md).

For a cold start without network coverage, use a self-contained build. From `app/frontend/mobile`, run `npm run android:offline` or `npm run ios:offline` on macOS. The development client can require Metro to load its code. The [offline restart test](Documentation/RECETTE_HORS_LIGNE.md) covers the queue, photo integrity and duplicate prevention.

## Project layout

| Folder | Contents |
| --- | --- |
| [Mobile app](app/frontend/mobile) | Expo and React Native app, assets, and tests |
| [Web portal](app/frontend/web) | Role-based dashboards, tours, inspections, maintenance and user access |
| [Backend](app/backend) | Spring Boot project and local PostgreSQL scripts |
| [Conception](Conception) | Design diagrams |
| [Documentation](Documentation) | Project requirements |

## Preview the local notebook on an iPhone

Install Node.js 24 and Expo Go, then run these commands from the repository root.

```powershell
Set-Location app/frontend/mobile
npm ci
npm run start -- --go --lan
```

Connect the computer and iPhone to the same Wi-Fi network. Sign in to Expo Go and use `npx expo login` in the mobile folder if you also need to sign in on the computer. Use the same account on both devices. Scan the QR code with the iPhone Camera app and allow Expo Go to access the local network if prompted. See the [mobile README](app/frontend/mobile/README.md) for browser, native build, and test commands.

## Local backend setup on Windows

The project targets Java 21. An installed JDK 21 or newer can build it; Maven 3.10.1 is provided by the wrapper.

From the repository root in PowerShell, open the backend and check your Java version. Set `JAVA_HOME` to your installed JDK directory if needed.

```powershell
Set-Location app/backend
.\mvnw.cmd -v
```

InfraGuard uses its own PostgreSQL 16 instance on `127.0.0.1:5433`, using binaries already installed with Odoo. Start it with:

```powershell
.\scripts\Start-LocalPostgres.ps1
```

On first run, this creates a local cluster, a generated administrator password, and the dedicated `infraguard` login and `infraguard_db` database. Later runs reuse them. The application login has no superuser, database-creation, or role-creation privileges. Data, logs, and the cluster administrator password live under `%LOCALAPPDATA%/InfraGuard/postgres`, outside OneDrive. Application credentials live in the Git-ignored `application-local.properties`. Keep the credential files private.

The separate instance binds only to the loopback interface. Odoo continues using its existing PostgreSQL instance on port 5432. To stop the InfraGuard instance:

```powershell
.\scripts\Stop-LocalPostgres.ps1
```

Start the database again after a reboot before running the backend. These scripts do not install a Windows service. For a different binary location, pass `-PgBin` with the PostgreSQL bin directory. For an existing server with known administrator credentials, `Initialize-LocalDatabase.ps1` is also available and prompts for its administrator password.

Run commands from the backend directory so Spring can find the local configuration:

```powershell
.\mvnw.cmd verify
.\mvnw.cmd spring-boot:run
```

Check `http://localhost:8080/actuator/health`; a working application and database return `{"status":"UP"}`. The secured mission, inspection, report and corrective-work endpoints require a configured OIDC issuer. See [local setup](Documentation/LOCAL_SETUP.md) and the [implementation checklist](Documentation/IMPLEMENTATION.md).

For IntelliJ, open the backend's `pom.xml`, use JDK 21 or newer for the project and Maven runner, and keep the run configuration's working directory set to the backend directory.

For manual setup, copy `application-local.properties.example` to `application-local.properties` and enter the dedicated database credentials. Deployment can instead supply `DB_URL`, `DB_USERNAME`, and `DB_PASSWORD` through environment variables.
