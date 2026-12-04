# ALC Inspector — imagen para el servidor.
# La imagen oficial de Playwright ya trae Chromium y sus librerías del sistema; su etiqueta DEBE coincidir con la
# versión de "playwright" de package-lock.json (hoy 1.63.0). Si actualizas Playwright, cambia también esta línea.
FROM mcr.microsoft.com/playwright:v1.63.0-noble

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data/ejecuciones \
    CHROMIUM_NO_SANDBOX=1 \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# dependencias primero (capa cacheable). --ignore-scripts evita el postinstall que descarga Chromium: ya viene en la imagen
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY server.js ./
COPY lib ./lib
COPY vista ./vista

# el historial de ejecuciones (JSON + capturas) se guarda en /app/data: se monta como volumen en docker-compose.yml
RUN mkdir -p /app/data && chown -R pwuser:pwuser /app
USER pwuser

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
