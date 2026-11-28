Característica: Auto-registro inteligente del alumno
  Como prestador de servicio social
  Quiero escanear el QR e ingresar mi nombre desde mi móvil
  Para registrar mi entrada del día sin solicitar apoyo administrativo

  Escenario: Primer registro de alumno nuevo
    Dado que el alumno "Carlos Mendoza" escanea un QR válido
    Y el sistema verifica que "Carlos Mendoza" no existe en la base de datos
    Cuando confirma su registro en la pantalla móvil
    Entonces el sistema crea su perfil con una meta por defecto de 480 horas
    Y activa inmediatamente su sesión de trabajo diaria de 4 horas

  Escenario: Acceso de alumno recurrente
    Dado que la alumna "Ana López" escanea un QR válido
    Y el sistema detecta que "Ana López" ya está registrada en la base de datos
    Cuando confirma su acceso desde el móvil
    Entonces el sistema omite el formulario de alta
    Y arranca su turno diario de 4 horas notificando al Dashboard
