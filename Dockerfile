# ==============================================================================
# Dockerfile - Sistema de Control de Asistencia y Servicio Social (RBAC)
# Optimizado para Node.js 20 Alpine en Producción
# ==============================================================================

FROM node:20-alpine AS production

# Instalar dependencias necesarias para compilar paquetes nativos si se requieren
RUN apk add --no-cache python3 make g++

# Establecer directorio de trabajo dentro del contenedor
WORKDIR /usr/src/app

# Configurar variables de entorno de producción
ENV NODE_ENV=production
ENV PORT=3005

# Copiar manifiestos de dependencias primero para optimizar capas de caché Docker
COPY package*.json ./

# Instalar únicamente dependencias de producción
RUN npm ci --only=production --ignore-scripts || npm install --omit=dev

# Limpiar herramientas de compilación para reducir la superficie y peso de la imagen
RUN apk del python3 make g++

# Copiar código fuente y archivos públicos
COPY . .

# Ajustar permisos para el usuario sin privilegios 'node' de Alpine
RUN chown -R node:node /usr/src/app

# Usar usuario estándar no root por seguridad
USER node

# Exponer el puerto configurado de la aplicación
EXPOSE 3005

# Monitoreo de salud del contenedor
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3005/login.html || exit 1

# Comando de inicio del servidor Node.js
CMD ["node", "server.js"]
