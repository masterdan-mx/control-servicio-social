Característica: Autenticación multi-usuario y control de acceso por roles (RBAC)
  Como usuario del sistema (Administrador u Operador)
  Quiero iniciar sesión con mis credenciales individuales y gestionar mi contraseña
  Para acceder únicamente a las funciones autorizadas según mi rol

  Escenario: Inicio de sesión exitoso de Operador
    Dado que existe el usuario operador "operador1" con rol "OPERATOR"
    Cuando ingresa su usuario "operador1" y contraseña "op123" en la pantalla de login
    Entonces el sistema autentica la sesión exitosamente
    Y redirige al Dashboard mostrando las opciones operativas sin el módulo de gestión de usuarios

  Escenario: Inicio de sesión exitoso de Administrador General
    Dado que existe el usuario administrador "admin" con rol "ADMIN"
    Cuando ingresa su usuario "admin" y contraseña "admin123" en la pantalla de login
    Entonces el sistema autentica la sesión como Administrador General
    Y despliega el Dashboard incluyendo la pestaña "Gestión de Usuarios del Sistema"

  Escenario: Cambio de contraseña propia
    Dado que el operador "operador1" tiene la sesión activa
    Cuando solicita cambiar su contraseña a "nuevaOp123"
    Entonces el sistema actualiza su clave en la base de datos
    Y las siguientes sesiones requieren la nueva contraseña
