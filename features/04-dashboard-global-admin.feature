Característica: Control de metas globales y gestión de alumnos
  Como administrador único
  Quiero ajustar las metas de horas globales y eliminar registros
  Para adaptar el sistema a requerimientos institucionales cambiantes

  Escenario: Modificación de la meta global de horas
    Dado que el alumno "Pedro Gómez" tiene una meta inicial de 480 horas
    Cuando el administrador edita su meta global a 500 horas
    Entonces el saldo de horas restantes se reajusta considerando la nueva meta
    Y la barra de progreso global actualiza su porcentaje en la vista de control

  Escenario: BBDD limpia mediante eliminación de prestadores
    Dado que el alumno "Diego Ruiz" está registrado en el sistema
    Cuando el administrador presiona el botón "Eliminar" junto a su nombre
    Entonces el sistema elimina permanentemente su perfil y su historial
    Y sus registros desaparecen de la vista diaria y de la vista global
