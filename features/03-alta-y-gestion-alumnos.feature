Característica: Alta manual y gestión integral de alumnos
  Como usuario administrativo (Admin u Operador)
  Quiero un módulo para dar de alta manualmente a nuevos alumnos e ingresar sus datos
  Para registrar su expediente antes de que escaneen el código QR

  Escenario: Registro manual de un alumno desde el Dashboard
    Dado que un operador o administrador está en el Dashboard
    Cuando abre el modal "Registrar Nuevo Alumno" e ingresa "Francisco Caros" con meta "480" horas
    Entonces el sistema guarda el perfil de "Francisco Caros" en SQLite
    Y el alumno aparece inmediatamente en la lista de "Meta Acumulada"
    Y cuando "Francisco Caros" escanea el QR por primera vez, el sistema lo reconoce sin pedirle auto-registro

  Escenario: Edición de meta y baja permanente de alumno
    Dado que el alumno "Francisco Caros" está registrado
    Cuando el usuario edita su meta a 500 horas o presiona "Eliminar Alumno"
    Entonces el sistema actualiza o remueve el perfil correspondientemente
