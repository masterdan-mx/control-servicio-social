Característica: Generación y rotación del QR Dinámico
  Como sistema de seguridad de asistencia
  Quiero actualizar el token del código QR cada 5 segundos
  Para evitar la suplantación mediante capturas de pantalla

  Escenario: Rotación periódica del código QR
    Dado que la pantalla de proyección del QR está abierta en la entrada
    Cuando transcurren 5 segundos de tiempo real
    Entonces el servidor emite un nuevo token cifrado vía WebSockets
    Y la interfaz actualiza el código QR en pantalla sin recargar la página

  Escenario: Intento de registro con QR expirado
    Dado que un alumno escanea un código QR generado hace 8 segundos
    Cuando envía su solicitud de registro desde el celular
    Entonces el sistema rechaza la petición con el mensaje "Código QR expirado, escanee de nuevo"
    Y no se inicia la cuenta de tiempo diaria
