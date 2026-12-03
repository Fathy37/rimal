# Rimal server + web client, all-in-one image.
# Works on Railway / Render / any Docker host. The host's PORT env var is used.

FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY server/ server/
RUN dotnet publish server/Rimal.Server.csproj -c Release -o /app

FROM mcr.microsoft.com/dotnet/runtime:8.0
WORKDIR /app
COPY --from=build /app .
COPY client-web/ client-web/
ENV RIMAL_DATA=/app/data
ENTRYPOINT ["dotnet", "rimal-server.dll"]
