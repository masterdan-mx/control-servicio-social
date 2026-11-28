Característica: Gestión de usuarios del sistema por Administrador General
  Como Administrador General
  Quiero dar de alta, eliminar y restablecer contraseñas de cuentas de operador
  Para controlar el personal autorizado a utilizar la plataforma

  Escenario: Creación de nuevo operador por el Admin
    Dado que el Administrador General ha iniciado sesión
    Cuando crea un usuario "operador4" con nombre "Laura Gómez" y rol "OPERATOR"
    Entonces el sistema registra la nueva cuenta en SQLite3
    Y el nuevo operador "operador4" puede iniciar sesión inmediatamente

  Escenario: Restricción de gestión de usuarios para el rol Operador
    Dado que el operador "operador1" tiene sesión activa
    Cuando intenta acceder a los endpoints o pestaña de administración de usuarios
    Entonces el sistema deniega el acceso con error 403 Prohibido

  Escenario: Eliminación de operador por el Admin
    Dado que existe el operador "operador3" en la base de datos
    Cuando el Administrador General presiona el botón "Eliminar Usuario" de "operador3"
    Entonces el sistema remueve la cuenta permanentemente de la base de datos
