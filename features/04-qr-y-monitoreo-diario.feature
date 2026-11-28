Característica: Generación de QR dinámico y monitoreo diario de 4 horas
  Como sistema antifraude y control diario
  Quiero rotar el token QR cada 5 segundos y monitorear el turno de 4 horas con alertas efímeras
  Para evitar suplantaciones y controlar la salida a tiempo

  Escenario: Rotación dinámica de token QR cada 5 segundos
    Dado que la pantalla de proyección QR está encendida
    Cuando transcurren 5 segundos de tiempo real
    Entonces el servidor emite un nuevo token por WebSockets
    Y los registros con tokens de más de 5 segundos son rechazados con "Código QR expirado, escanee de nuevo"

  Escenario: Monitoreo de turno diario con horas extra y alerta efímera
    Dado que el alumno "Carlos Mendoza" escanea un QR válido e inicia su turno
    Cuando se asignan +2H Extra a su turno diario
    Entonces su tiempo límite del día se incrementa a 6 horas
    Y al finalizar las 4 horas cumplidas, su tarjeta se torna rosa pastel (#FBCFE8)
    Y se despliega una alerta efímera en el Dashboard que se autodestruye en 5 minutos
