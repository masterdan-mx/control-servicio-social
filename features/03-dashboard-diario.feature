Característica: Dashboard diario, horas extra y alerta efímera
  Como administrador único
  Quiero monitorear las tarjetas bento de 4 horas y gestionar tiempos extraordinarios
  Para controlar las salidas del personal y mantener limpia la pantalla

  Escenario: Alerta efímera al finalizar las 4 horas
    Dado que el alumno "Juan Pérez" está activo en su turno de 4 horas
    Cuando el temporizador llega a las 4 horas cumplidas
    Entonces la tarjeta bento de "Juan Pérez" se torna de color rosa pastel (#FBCFE8) con resplandor suave
    Y se despliega un banner flotante en el Dashboard notificando su salida
    Y al transcurrir 5 minutos la notificación desaparece automáticamente de la pantalla

  Escenario: Asignación de horas extra extraordinarias
    Dado que la alumna "Sofía Torres" requiere apoyar con 2 horas adicionales hoy
    Cuando el administrador hace clic en el botón "+2H Extra" en su tarjeta bento
    Entonces el tiempo límite diario de "Sofía Torres" se ajusta a 6 horas
    Y la tarjeta recalcula su porcentaje sobre el nuevo total
    Y al concluir se descuentan 6 horas reales de su saldo global
