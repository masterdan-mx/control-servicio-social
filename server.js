require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const server = http.createServer(app);

let io;
try {
  const { Server } = require('socket.io');
  io = new Server(server, { cors: { origin: '*' } });
} catch (e) {
  io = null;
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const HMAC_SECRET = process.env.HMAC_SECRET || 'antigravity_rbac_secret_key_2026_v5';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://nlejhyxbraisxkqunxld.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_ANON_KEY;

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

function hashPassword(password) {
  return crypto.createHash('sha256').update(password + 'antigravity_salt').digest('hex');
}

function generateStatelessToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    role: user.role,
    exp: Date.now() + 86400000 * 30 // 30 días
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', HMAC_SECRET).update(payloadB64).digest('hex');
  return `${payloadB64}.${signature}`;
}

function verifyStatelessToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, signature] = parts;
  const expectedSignature = crypto.createHmac('sha256', HMAC_SECRET).update(payloadB64).digest('hex');

  if (signature !== expectedSignature) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

function requireAuth(req, res, next) {
  let token = req.headers['authorization'] || req.headers['x-session-token'] || req.query.token;
  if (token && token.startsWith('Bearer ')) {
    token = token.substring(7);
  }

  const user = verifyStatelessToken(token);
  if (!user) {
    return res.status(401).json({ success: false, message: 'No autorizado. Inicie sesión.' });
  }

  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ success: false, message: 'Acceso denegado. Se requiere rol Administrador General.' });
  }
  next();
}

function requireOperatorOrAdmin(req, res, next) {
  if (!req.user || (req.user.role !== 'ADMIN' && req.user.role !== 'OPERATOR')) {
    return res.status(403).json({ success: false, message: 'Acceso denegado. Se requiere rol Operador o Administrador General.' });
  }
  next();
}

function getCalculatedQrToken() {
  const now = Date.now();
  const slot = Math.floor(now / 30000);
  const token = crypto.createHmac('sha256', 'qr_secret_2026').update(`slot_${slot}`).digest('hex').substring(0, 24);
  const expiresAt = (slot + 1) * 30000;
  return { token, createdAt: slot * 30000, expiresAt, durationMs: 30000 };
}

async function logAudit(userName, userRole, action, details) {
  try {
    await supabase.from('audit_logs').insert([{
      user_name: userName || 'Sistema',
      user_role: userRole || 'SISTEMA',
      action: action,
      details: details
    }]);
  } catch(e) {
    console.error('Error logging audit:', e);
  }
}

async function checkMilestones(student) {
  if (!student || !student.target_hours) return null;
  const pct = (student.accumulated_hours / student.target_hours) * 100;
  const currentNotified = (student.milestones_notified || '').split(',').filter(Boolean);
  let newMilestone = null;

  if (pct >= 100 && !currentNotified.includes('100')) {
    newMilestone = 100;
    currentNotified.push('100');
  } else if (pct >= 75 && !currentNotified.includes('75')) {
    newMilestone = 75;
    currentNotified.push('75');
  } else if (pct >= 50 && !currentNotified.includes('50')) {
    newMilestone = 50;
    currentNotified.push('50');
  }

  if (newMilestone) {
    const updatedStr = currentNotified.join(',');
    await supabase.from('students').update({ milestones_notified: updatedStr }).eq('id', student.id);
  }
  return newMilestone;
}

function getCalendarDayString(timestampMs) {
  const d = new Date(timestampMs || Date.now());
  const dateOptions = { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' };
  const parts = new Intl.DateTimeFormat('en-US', dateOptions).formatToParts(d);
  const year = parts.find(p => p.type === 'year').value;
  const month = parts.find(p => p.type === 'month').value;
  const day = parts.find(p => p.type === 'day').value;
  return `${year}-${month}-${day}`;
}

async function autoClosePreviousDaySessions() {
  const now = Date.now();
  const todayStr = getCalendarDayString(now);

  try {
    const { data: openSessions } = await supabase
      .from('sessions')
      .select('*, students(full_name, accumulated_hours)')
      .in('status', ['ACTIVE', 'OVERTIME']);

    for (const s of (openSessions || [])) {
      const sessionDay = getCalendarDayString(s.start_time);
      if (sessionDay !== todayStr) {
        // Sesión de día anterior -> cerrar automáticamente a medianoche
        const baseHours = (s.target_minutes || 240) / 60;
        const currentAcc = s.students ? (s.students.accumulated_hours || 0) : 0;
        const newAcc = currentAcc + baseHours;

        await supabase.from('sessions').update({
          status: 'COMPLETED',
          hours_credited: baseHours,
          overtime_decision: 'MIDNIGHT_AUTO_CUT'
        }).eq('id', s.id);

        if (s.student_id) {
          await supabase.from('students').update({ accumulated_hours: newAcc }).eq('id', s.student_id);
        }

        await logAudit('Sistema (Medianoche)', 'SISTEMA', 'CORTE_MEDIANOCHE', `Corte automático a las 12:00 AM para ${s.students?.full_name || 'Alumno'}. Acreditadas ${baseHours}h del turno anterior.`);
      }
    }
  } catch (err) {
    console.error('Error cerrando sesiones del día anterior:', err);
  }
}

async function autoCompleteExpiredSessions() {
  const now = Date.now();
  const GRACE_MS = 15 * 60 * 1000; // 15 minutos de margen en pantalla antes de auto-cerrar
  try {
    const { data: openSessions } = await supabase
      .from('sessions')
      .select('*, students(id, full_name, accumulated_hours, target_hours, milestones_notified)')
      .in('status', ['ACTIVE', 'OVERTIME']);

    for (const s of (openSessions || [])) {
      if (s.status === 'PAUSED') continue; // En pausa no se auto-completa

      const totalTargetMinutes = (s.target_minutes || 240) + (s.extra_minutes || 0);
      const totalDurationMs = totalTargetMinutes * 60 * 1000;
      const effectiveElapsedMs = (now - s.start_time) - (s.total_paused_ms || 0);

      // Auto-completar ÚNICAMENTE al agotar las horas objetivo MÁS los 15 minutos de margen
      if (effectiveElapsedMs >= totalDurationMs + GRACE_MS) {
        const hoursCredited = totalTargetMinutes / 60;
        const currentAcc = s.students ? (s.students.accumulated_hours || 0) : 0;
        const newAcc = currentAcc + hoursCredited;

        await supabase.from('sessions').update({
          status: 'COMPLETED',
          hours_credited: hoursCredited,
          overtime_decision: 'AUTO_CUT_COMPLETED'
        }).eq('id', s.id);

        if (s.student_id) {
          await supabase.from('students').update({ accumulated_hours: newAcc }).eq('id', s.student_id);
          if (s.students) {
            await checkMilestones({ ...s.students, accumulated_hours: newAcc });
          }
        }

        await logAudit('Sistema (Auto-corte)', 'SISTEMA', 'CORTE_AUTOMATICO_TURNO', `Turno de ${hoursCredited}h completado automáticamente tras 30 min de margen para ${s.students?.full_name || 'Alumno'}. Acreditadas ${hoursCredited}h.`);
        if (io) io.emit('dashboard_update', { type: 'SESSION_AUTO_COMPLETED', sessionId: s.id });
      }
    }
  } catch (err) {
    console.error('Error auto-completando sesiones expiradas:', err);
  }
}

// Router Express Principal para API
const router = express.Router();

router.post('/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ success: false, message: 'Usuario y contraseña requeridos' });
  }

  try {
    const hashed = hashPassword(password);
    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .ilike('username', username.trim())
      .eq('password_hash', hashed)
      .maybeSingle();

    if (error || !user) {
      return res.status(401).json({ success: false, message: 'Credenciales inválidas' });
    }

    const token = generateStatelessToken(user);
    res.json({
      success: true,
      token,
      user: { id: user.id, username: user.username, fullName: user.full_name, role: user.role },
      message: `¡Bienvenido ${user.full_name}! (${user.role})`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error de servidor' });
  }
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({ success: true, user: req.user });
});

router.put('/auth/change-password', requireAuth, async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  if (!newPassword || newPassword.length < 4) {
    return res.status(400).json({ success: false, message: 'La nueva contraseña debe tener al menos 4 caracteres' });
  }

  try {
    const oldHash = hashPassword(oldPassword);
    const { data: user } = await supabase
      .from('users')
      .select('*')
      .eq('id', req.user.id)
      .eq('password_hash', oldHash)
      .maybeSingle();

    if (!user) return res.status(400).json({ success: false, message: 'La contraseña actual es incorrecta' });

    const newHash = hashPassword(newPassword);
    await supabase.from('users').update({ password_hash: newHash, plain_password: newPassword }).eq('id', req.user.id);
    res.json({ success: true, message: 'Contraseña actualizada correctamente.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error actualizando contraseña' });
  }
});

router.get('/admin/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { data: users } = await supabase
      .from('users')
      .select('id, username, full_name, role, plain_password, created_at')
      .order('id', { ascending: true });
    res.json({ success: true, users: users || [] });
  } catch (err) {
    res.status(500).json({ success: false, users: [] });
  }
});

router.post('/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const { username, password, fullName, role } = req.body;
  if (!username || !password || !fullName) {
    return res.status(400).json({ success: false, message: 'Campos incompletos' });
  }

  try {
    let userRole = 'VISUALIZER';
    if (role === 'ADMIN') userRole = 'ADMIN';
    else if (role === 'OPERATOR') userRole = 'OPERATOR';

    const hashed = hashPassword(password);

    const { data, error } = await supabase
      .from('users')
      .insert([{
        username: username.trim(),
        password_hash: hashed,
        plain_password: password.trim(),
        full_name: fullName.trim(),
        role: userRole
      }])
      .select()
      .single();

    if (error) return res.status(400).json({ success: false, message: 'El usuario ya existe' });
    await logAudit(req.user.fullName, req.user.role, 'USUARIO_CREADO', `Usuario ${username} (${userRole}) creado.`);
    res.json({ success: true, user: data, message: `Usuario ${username} (${userRole}) creado correctamente.` });
  } catch (err) {
    res.status(400).json({ success: false, message: 'Error creando usuario' });
  }
});

router.delete('/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const userId = req.params.id;
  if (parseInt(userId, 10) === req.user.id) return res.status(400).json({ success: false, message: 'No puedes eliminar tu cuenta propia' });

  try {
    await supabase.from('users').delete().eq('id', userId);
    res.json({ success: true, message: 'Usuario eliminado.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error eliminando usuario' });
  }
});

router.get('/qr-token', (req, res) => {
  res.json(getCalculatedQrToken());
});

router.post('/students', requireAuth, async (req, res) => {
  const { fullName, enrollmentId, targetHours } = req.body;
  if (!fullName || !fullName.trim()) {
    return res.status(400).json({ success: false, message: 'El nombre completo es requerido' });
  }

  const cleanName = fullName.trim();
  const cleanEnrollment = enrollmentId ? enrollmentId.trim() : `MAT-${Math.floor(10000 + Math.random() * 90000)}`;
  const goal = parseFloat(targetHours) || 480;

  try {
    // Verificar duplicado (case-insensitive) antes de insertar
    const { data: existing } = await supabase
      .from('students')
      .select('id, full_name')
      .ilike('full_name', cleanName)
      .maybeSingle();

    if (existing) {
      return res.status(409).json({
        success: false,
        message: `El alumno "${existing.full_name}" ya está registrado en el sistema.`
      });
    }

    const { data: newStudent, error } = await supabase
      .from('students')
      .insert([{ full_name: cleanName, enrollment_id: cleanEnrollment, target_hours: goal, accumulated_hours: 0 }])
      .select()
      .single();

    // Constraint de BD como segunda barrera contra race conditions
    if (error && error.code === '23505') {
      return res.status(409).json({ success: false, message: `El alumno "${cleanName}" ya existe en el sistema.` });
    }
    if (error) return res.status(500).json({ success: false, message: 'Error registrando alumno' });

    if (io) io.emit('dashboard_update', { type: 'STUDENT_CREATED_MANUALLY', student: newStudent });
    await logAudit(req.user.fullName, req.user.role, 'ALUMNO_CREADO', `Alta manual de ${cleanName} con meta de ${goal}h.`);
    res.json({
      success: true,
      student: newStudent,
      message: `Alumno ${cleanName} dado de alta con meta de ${goal}h.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error inesperado registrando alumno' });
  }
});

router.post('/alumnos', requireAuth, (req, res) => {
  req.url = '/students';
  return router.handle(req, res);
});

router.post('/register-scan', async (req, res) => {
  const { token, fullName, enrollmentId, confirmNew, requestedHours } = req.body;
  if (!fullName || !fullName.trim()) return res.status(400).json({ success: false, message: 'Nombre requerido' });

  const cleanName = fullName.trim();
  const cleanEnrollment = enrollmentId ? enrollmentId.trim() : null;
  const now = Date.now();
  const currentSlot = Math.floor(now / 30000);

  const validTokens = [
    crypto.createHmac('sha256', 'qr_secret_2026').update(`slot_${currentSlot}`).digest('hex').substring(0, 24),
    crypto.createHmac('sha256', 'qr_secret_2026').update(`slot_${currentSlot - 1}`).digest('hex').substring(0, 24)
  ];

  if (!validTokens.includes(token)) {
    return res.status(400).json({ success: false, message: 'Código QR expirado, escanee de nuevo' });
  }

  try {
    // Buscar alumno por nombre completo (case-insensitive) o matrícula
    let studentRow = null;
    const { data: matchByName } = await supabase
      .from('students')
      .select('*')
      .ilike('full_name', cleanName)
      .maybeSingle();

    if (matchByName) {
      studentRow = matchByName;
    } else if (cleanEnrollment) {
      const { data: matchByEnrollment } = await supabase
        .from('students')
        .select('*')
        .ilike('enrollment_id', cleanEnrollment)
        .maybeSingle();
      if (matchByEnrollment) studentRow = matchByEnrollment;
    }

    if (!studentRow) {
      // Si el alumno no existe y NO ha confirmado ser nuevo -> Pedir confirmación
      if (!confirmNew) {
        return res.json({
          success: true,
          isFirstTime: true,
          message: `No encontramos a "${cleanName}" en el sistema. ¿Es tu primera vez registrándote?`,
          fullName: cleanName,
          enrollmentId: cleanEnrollment || `MAT-${Math.floor(10000 + Math.random() * 90000)}`
        });
      }

      // Si confirmó ser nuevo -> Crear el registro
      const finalEnrollment = cleanEnrollment || `MAT-${Math.floor(10000 + Math.random() * 90000)}`;
      const { data: newStudent, error } = await supabase
        .from('students')
        .insert([{ full_name: cleanName, enrollment_id: finalEnrollment, target_hours: 480, accumulated_hours: 0 }])
        .select()
        .single();

      if (error && error.code === '23505') {
        const { data: recovered } = await supabase.from('students').select('*').ilike('full_name', cleanName).maybeSingle();
        studentRow = recovered;
      } else if (error || !newStudent) {
        return res.status(500).json({ success: false, message: 'Error registrando alumno en el sistema' });
      } else {
        studentRow = newStudent;
      }
    }

    await startStudentSession(studentRow, false, res, requestedHours);
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error procesando scan QR' });
  }
});

async function startStudentSession(student, isNewStudent, res, requestedHoursInput) {
  const now = Date.now();
  const parsedHours = parseFloat(requestedHoursInput);
  const wantsCustom = !isNaN(parsedHours) && parsedHours > 0 && parsedHours !== 4 && parsedHours <= 8;
  const initialTargetMinutes = wantsCustom ? 240 : (parsedHours ? parsedHours * 60 : 240); // Base de 4h si requiere aprobación

  try {
    await autoClosePreviousDaySessions();

    // Verificar sesión activa o en pausa existente del mismo día
    const { data: existingSession } = await supabase
      .from('sessions')
      .select('*')
      .eq('student_id', student.id)
      .in('status', ['ACTIVE', 'PAUSED'])
      .maybeSingle();

    if (existingSession) {
      // Si la sesión estaba EN PAUSA -> Reanudar turno mediante este escaneo QR
      if (existingSession.status === 'PAUSED') {
        const pausedAt = existingSession.paused_at || now;
        const pausedDuration = Math.max(0, now - pausedAt);
        const newTotalPaused = (existingSession.total_paused_ms || 0) + pausedDuration;

        const { data: resumedSession } = await supabase
          .from('sessions')
          .update({
            status: 'ACTIVE',
            paused_at: null,
            total_paused_ms: newTotalPaused
          })
          .eq('id', existingSession.id)
          .select()
          .single();

        await logAudit(student.full_name, 'ALUMNO', 'TURNO_REANUDADO', `Reanudó su turno mediante escaneo QR. Estuvo en pausa ${Math.round(pausedDuration / 60000)} min.`);

        if (io) io.emit('dashboard_update', { type: 'SESSION_RESUMED', student, session: resumedSession || existingSession });

        return res.json({
          success: true,
          resumed: true,
          message: `¡Bienvenido de vuelta, ${student.full_name}! Tu turno ha sido reanudado exitosamente.`,
          student,
          session: resumedSession || existingSession
        });
      }

      // Si ya está activa y pide cambio de horas
      if (wantsCustom) {
        const { data: newReq } = await supabase
          .from('shift_requests')
          .insert([{
            student_id: student.id,
            session_id: existingSession.id,
            requested_hours: parsedHours,
            reason: `Solicitud para ajustar turno a ${parsedHours} horas`
          }])
          .select()
          .single();

        if (io) io.emit('dashboard_update', { type: 'NEW_SHIFT_REQUEST', request: newReq, student });
        return res.json({
          success: true,
          alreadyActive: true,
          pendingApproval: true,
          message: `¡Hola ${student.full_name}! Ya tienes turno activo. Se envió notificación al administrador para autorizar tu turno de ${parsedHours}h.`,
          student,
          session: existingSession
        });
      }

      if (io) io.emit('dashboard_update', { type: 'SESSION_RENEWED', student, session: existingSession });
      return res.json({
        success: true,
        alreadyActive: true,
        message: `¡Hola ${student.full_name}! Ya tienes un turno activo en curso.`,
        student,
        session: existingSession
      });
    }

    // Crear nueva sesión
    const sessionTarget = wantsCustom ? 240 : initialTargetMinutes;
    const { data: newSession, error } = await supabase
      .from('sessions')
      .insert([{ student_id: student.id, start_time: now, target_minutes: sessionTarget, status: 'ACTIVE' }])
      .select()
      .single();

    if (error && error.code === '23505') {
      const { data: raceSession } = await supabase.from('sessions').select('*').eq('student_id', student.id).eq('status', 'ACTIVE').maybeSingle();
      return res.json({
        success: true,
        alreadyActive: true,
        message: `¡Hola ${student.full_name}! Ya tienes un turno activo en curso.`,
        student,
        session: raceSession
      });
    }

    // Si pidió horas diferentes (ej: 2h, 3h, 5h, 6h) -> Crear solicitud pendiente de aprobación
    if (wantsCustom && newSession) {
      const { data: createdReq } = await supabase
        .from('shift_requests')
        .insert([{
          student_id: student.id,
          session_id: newSession.id,
          requested_hours: parsedHours,
          reason: `Solicitud de turno de ${parsedHours} horas al registrar entrada`
        }])
        .select()
        .single();

      if (io) io.emit('dashboard_update', { type: 'NEW_SHIFT_REQUEST', request: createdReq, student });

      return res.json({
        success: true,
        alreadyActive: false,
        pendingApproval: true,
        message: `¡Acceso verificado! Turno iniciado. Tu solicitud para cumplir ${parsedHours}h fue enviada a los administradores para aprobación.`,
        student,
        session: newSession
      });
    }

    if (io) io.emit('dashboard_update', { type: 'SESSION_STARTED', student, session: newSession });
    return res.json({
      success: true,
      alreadyActive: false,
      message: `¡Acceso verificado! Turno de 4h iniciado para ${student.full_name}.`,
      student,
      session: newSession
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error iniciando sesión de turno' });
  }
}

router.get('/dashboard-data', async (req, res) => {
  try {
    const now = Date.now();
    await autoClosePreviousDaySessions();
    await autoCompleteExpiredSessions();

    // 1. Traer sesiones ACTIVE y PAUSED actuales
    const { data: activeSessionsRaw } = await supabase
      .from('sessions')
      .select('*, students(full_name, enrollment_id, target_hours, accumulated_hours)')
      .in('status', ['ACTIVE', 'PAUSED']);

    const activeSessions = (activeSessionsRaw || []).map(s => ({
      ...s,
      full_name: s.students?.full_name || '',
      enrollment_id: s.students?.enrollment_id || '',
      target_hours: s.students?.target_hours || 480,
      accumulated_hours: s.students?.accumulated_hours || 0
    }));

    // 3. Traer sesiones OVERTIME (pendientes de decisión admin)
    const { data: overtimeRaw } = await supabase
      .from('sessions')
      .select('*, students(full_name, enrollment_id, target_hours, accumulated_hours)')
      .eq('status', 'OVERTIME');

    const overtimeSessions = (overtimeRaw || []).map(s => ({
      ...s,
      full_name: s.students?.full_name || '',
      enrollment_id: s.students?.enrollment_id || '',
      target_hours: s.students?.target_hours || 480,
      accumulated_hours: s.students?.accumulated_hours || 0
    }));

    // 4. Solicitudes pendientes de cambio de horas
    const { data: pendingRequestsRaw } = await supabase
      .from('shift_requests')
      .select('*, students(full_name, enrollment_id), sessions(target_minutes, extra_minutes, start_time)')
      .eq('status', 'PENDING')
      .order('created_at', { ascending: false });

    const pendingRequests = (pendingRequestsRaw || []).map(r => ({
      ...r,
      full_name: r.students?.full_name || 'Alumno',
      enrollment_id: r.students?.enrollment_id || '',
      current_target_minutes: r.sessions?.target_minutes || 240
    }));

    // 5. Todos los alumnos
    const { data: allStudents } = await supabase
      .from('students')
      .select('*')
      .order('created_at', { ascending: false });

    res.json({ activeSessions, overtimeSessions, pendingRequests: pendingRequests || [], allStudents: allStudents || [] });
  } catch (err) {
    res.status(500).json({ activeSessions: [], overtimeSessions: [], pendingRequests: [], allStudents: [] });
  }
});

// Endpoint: Aprobar solicitud de horas del alumno
router.post('/shift-requests/:id/approve', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const reqId = req.params.id;
  try {
    const { data: request } = await supabase
      .from('shift_requests')
      .select('*, students(full_name)')
      .eq('id', reqId)
      .maybeSingle();

    if (!request || request.status !== 'PENDING') {
      return res.status(404).json({ success: false, message: 'Solicitud no encontrada o ya procesada' });
    }

    const targetMinutes = Math.round(request.requested_hours * 60);

    // Actualizar la sesión del alumno con los minutos autorizados
    await supabase.from('sessions').update({
      target_minutes: targetMinutes
    }).eq('id', request.session_id);

    // Marcar la solicitud como APROBADA
    await supabase.from('shift_requests').update({
      status: 'APPROVED',
      resolved_by: req.user.fullName,
      resolved_at: new Date().toISOString()
    }).eq('id', reqId);

    await logAudit(
      req.user.fullName,
      req.user.role,
      'TURNO_HORAS_APROBADAS',
      `Se aprobó el turno de ${request.requested_hours}h para ${request.students?.full_name || 'Alumno'}.`
    );

    if (io) io.emit('dashboard_update', { type: 'SHIFT_REQUEST_RESOLVED', reqId, status: 'APPROVED' });
    res.json({ success: true, message: `Turno de ${request.requested_hours}h aprobado para ${request.students?.full_name}.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error aprobando solicitud' });
  }
});

// Endpoint: Rechazar solicitud de horas del alumno (mantiene las 4h por defecto)
router.post('/shift-requests/:id/reject', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const reqId = req.params.id;
  try {
    const { data: request } = await supabase
      .from('shift_requests')
      .select('*, students(full_name)')
      .eq('id', reqId)
      .maybeSingle();

    if (!request || request.status !== 'PENDING') {
      return res.status(404).json({ success: false, message: 'Solicitud no encontrada o ya procesada' });
    }

    await supabase.from('shift_requests').update({
      status: 'REJECTED',
      resolved_by: req.user.fullName,
      resolved_at: new Date().toISOString()
    }).eq('id', reqId);

    await logAudit(
      req.user.fullName,
      req.user.role,
      'TURNO_HORAS_RECHAZADAS',
      `Se rechazó la solicitud de ${request.requested_hours}h para ${request.students?.full_name || 'Alumno'}. Se mantiene en 4h estándar.`
    );

    if (io) io.emit('dashboard_update', { type: 'SHIFT_REQUEST_RESOLVED', reqId, status: 'REJECTED' });
    res.json({ success: true, message: `Solicitud rechazada. El turno se mantiene en 4 horas normales.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error rechazando solicitud' });
  }
});

// Endpoint: Admin aprueba tiempo extra en sesión OVERTIME → vuelve ACTIVE con +1h
router.post('/sessions/:id/approve-overtime', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const sessionId = req.params.id;
  try {
    const { data: session } = await supabase.from('sessions').select('*').eq('id', sessionId).maybeSingle();
    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });

    const addedMinutes = 60; // +1 hora extra por aprobación
    await supabase.from('sessions').update({
      status: 'ACTIVE',
      extra_minutes: (session.extra_minutes || 0) + addedMinutes,
      overtime_decision: 'APPROVED',
      overtime_notified_at: null
    }).eq('id', sessionId);

    if (io) io.emit('dashboard_update', { type: 'OVERTIME_APPROVED', sessionId });
    res.json({ success: true, message: '+1H extra aprobada. Sesión reactivada.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error aprobando tiempo extra' });
  }
});

// Endpoint: Admin rechaza y corta la sesión OVERTIME → COMPLETED con horas reales
router.post('/sessions/:id/cut-overtime', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const sessionId = req.params.id;
  try {
    const { data: session } = await supabase
      .from('sessions')
      .select('*, students(accumulated_hours)')
      .eq('id', sessionId)
      .maybeSingle();
    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });

    const hoursCredited = session.target_minutes / 60; // Solo horas base, sin overtime
    const currentAcc = session.students?.accumulated_hours || 0;

    await supabase.from('sessions').update({
      status: 'COMPLETED',
      hours_credited: hoursCredited,
      overtime_decision: 'CUT'
    }).eq('id', sessionId);

    await supabase.from('students').update({
      accumulated_hours: currentAcc + hoursCredited
    }).eq('id', session.student_id);

    if (io) io.emit('dashboard_update', { type: 'OVERTIME_CUT', sessionId });
    res.json({ success: true, message: `Sesión cortada. ${hoursCredited}h acreditadas.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error cortando sesión' });
  }
});

// Endpoint: alumno consulta status de su sesión activa, en pausa u OVERTIME
router.get('/session-status', async (req, res) => {
  const { fullName } = req.query;
  if (!fullName) return res.status(400).json({ success: false });
  try {
    await autoClosePreviousDaySessions();
    await autoCompleteExpiredSessions();
    const { data: student } = await supabase.from('students').select('*').ilike('full_name', fullName.trim()).maybeSingle();
    if (!student) return res.json({ success: false, message: 'Alumno no encontrado' });

    const { data: session } = await supabase
      .from('sessions')
      .select('*')
      .eq('student_id', student.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const milestone = await checkMilestones(student);
    res.json({ success: true, student, session: session || null, newMilestone: milestone });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

// Endpoint: Alumno pausa su turno (máximo 2 veces por sesión)
router.post('/sessions/:id/pause', async (req, res) => {
  const sessionId = req.params.id;
  const now = Date.now();

  try {
    const { data: session } = await supabase
      .from('sessions')
      .select('*, students(full_name)')
      .eq('id', sessionId)
      .maybeSingle();

    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });
    if (session.status !== 'ACTIVE') {
      return res.status(400).json({ success: false, message: 'La sesión no se encuentra activa' });
    }

    const currentPauseCount = session.pause_count || 0;
    if (currentPauseCount >= 2) {
      return res.status(400).json({
        success: false,
        message: 'Has alcanzado el límite máximo permitido de 2 pausas por jornada.'
      });
    }

    const { data: updatedSession } = await supabase
      .from('sessions')
      .update({
        status: 'PAUSED',
        paused_at: now,
        pause_count: currentPauseCount + 1
      })
      .eq('id', sessionId)
      .select()
      .single();

    await logAudit(
      session.students?.full_name || 'Alumno',
      'ALUMNO',
      'TURNO_PAUSADO',
      `Pausó su turno (Pausa ${currentPauseCount + 1} de 2).`
    );

    if (io) io.emit('dashboard_update', { type: 'SESSION_PAUSED', sessionId, session: updatedSession });

    res.json({
      success: true,
      message: `Turno pausado (Pausa ${currentPauseCount + 1} de 2). Para reanudar, escanea el código QR al volver.`,
      session: updatedSession
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error pausando turno' });
  }
});

// Endpoint: Admin/Operador reanuda manualmente un turno en pausa
router.post('/sessions/:id/resume', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const sessionId = req.params.id;
  const now = Date.now();

  try {
    const { data: session } = await supabase
      .from('sessions')
      .select('*, students(full_name)')
      .eq('id', sessionId)
      .maybeSingle();

    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });
    if (session.status !== 'PAUSED') {
      return res.status(400).json({ success: false, message: 'La sesión no está en pausa' });
    }

    const pausedAt = session.paused_at || now;
    const pausedDuration = Math.max(0, now - pausedAt);
    const newTotalPaused = (session.total_paused_ms || 0) + pausedDuration;

    const { data: resumedSession } = await supabase
      .from('sessions')
      .update({
        status: 'ACTIVE',
        paused_at: null,
        total_paused_ms: newTotalPaused
      })
      .eq('id', sessionId)
      .select()
      .single();

    const studentName = session.students?.full_name || 'Alumno';
    const pausedMinutes = Math.round(pausedDuration / 60000);

    await logAudit(
      req.user?.fullName || 'Admin',
      req.user?.role || 'ADMIN',
      'TURNO_REANUDADO_ADMIN',
      `Reanudó manualmente el turno de ${studentName}. Estuvo en pausa ${pausedMinutes} min.`
    );

    if (io) io.emit('dashboard_update', { type: 'SESSION_RESUMED', sessionId, session: resumedSession });

    res.json({
      success: true,
      message: `Turno de ${studentName} reanudado. Estuvo ${pausedMinutes} min en pausa.`,
      session: resumedSession
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error reanudando turno' });
  }
});

router.get('/admin/audit-logs', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { data: logs } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    res.json({ success: true, logs: logs || [] });
  } catch (err) {
    res.status(500).json({ success: false, logs: [] });
  }
});


router.post('/sessions/:id/extra-hours', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const sessionId = req.params.id;
  const added = parseInt(req.body.extraMinutes, 10) || 60;

  try {
    const { data: session } = await supabase.from('sessions').select('*').eq('id', sessionId).maybeSingle();
    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });

    const newExtra = (session.extra_minutes || 0) + added;
    await supabase.from('sessions').update({ extra_minutes: newExtra }).eq('id', sessionId);

    if (io) io.emit('dashboard_update', { type: 'EXTRA_HOURS_ADDED', sessionId, addedMinutes: added });
    res.json({ success: true, message: `+${added / 60}H Extra agregadas correctamente.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error agregando horas extra' });
  }
});

router.post('/sessions/:id/complete', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const sessionId = req.params.id;
  try {
    const { data: session } = await supabase
      .from('sessions')
      .select('*, students(accumulated_hours)')
      .eq('id', sessionId)
      .maybeSingle();

    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });

    const totalHoursDone = (session.target_minutes + session.extra_minutes) / 60;
    const currentAcc = session.students ? session.students.accumulated_hours : 0;
    const newAccumulated = currentAcc + totalHoursDone;

    await supabase.from('sessions').update({ status: 'COMPLETED', hours_credited: totalHoursDone }).eq('id', sessionId);
    await supabase.from('students').update({ accumulated_hours: newAccumulated }).eq('id', session.student_id);

    if (io) io.emit('dashboard_update', { type: 'SESSION_COMPLETED', sessionId, hoursCredited: totalHoursDone });
    res.json({ success: true, message: `Sesión completada. Se acreditaron ${totalHoursDone} horas.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error concluyendo turno' });
  }
});

router.post('/sessions/:id/cancel', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const sessionId = req.params.id;
  try {
    const { data: session } = await supabase
      .from('sessions')
      .select('*, students(full_name)')
      .eq('id', sessionId)
      .maybeSingle();

    if (!session) return res.status(404).json({ success: false, message: 'Sesión no encontrada' });

    const now = Date.now();
    const elapsedMs = now - session.start_time;
    const elapsedMinutes = Math.max(0, Math.floor(elapsedMs / (1000 * 60)));
    const elapsedHours = (elapsedMs / (1000 * 60 * 60)).toFixed(2);

    await supabase.from('sessions').update({
      status: 'CANCELED',
      hours_credited: 0,
      overtime_decision: 'CANCELED_BY_OPERATOR'
    }).eq('id', sessionId);

    await logAudit(
      req.user.fullName,
      req.user.role,
      'TURNO_CANCELADO',
      `Turno cancelado para ${session.students?.full_name || 'Alumno'}. Se descartaron ${elapsedMinutes} min (${elapsedHours}h) transcurridos del turno. 0 horas acreditadas.`
    );

    if (io) io.emit('dashboard_update', { type: 'SESSION_CANCELED', sessionId });
    res.json({ success: true, message: `Turno cancelado. Se descartaron ${elapsedMinutes} min transcurridos del turno.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error cancelando turno' });
  }
});

router.put('/students/:id/goal', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const studentId = req.params.id;
  const newGoal = parseFloat(req.body.targetHours);
  if (isNaN(newGoal) || newGoal <= 0) return res.status(400).json({ success: false, message: 'Meta inválida' });

  try {
    await supabase.from('students').update({ target_hours: newGoal }).eq('id', studentId);
    if (io) io.emit('dashboard_update', { type: 'STUDENT_GOAL_UPDATED', studentId, newGoal });
    res.json({ success: true, message: `Meta de horas ajustada a ${newGoal}h.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error actualizando meta' });
  }
});

router.put('/students/:id/hours', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const studentId = req.params.id;
  const newAccumulated = parseFloat(req.body.accumulatedHours);
  if (isNaN(newAccumulated) || newAccumulated < 0) {
    return res.status(400).json({ success: false, message: 'Horas acumuladas inválidas' });
  }

  try {
    await supabase.from('students').update({ accumulated_hours: newAccumulated }).eq('id', studentId);
    if (io) io.emit('dashboard_update', { type: 'STUDENT_HOURS_UPDATED', studentId, newAccumulated });
    res.json({ success: true, message: `Horas acumuladas actualizadas a ${newAccumulated}h.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error actualizando horas acumuladas' });
  }
});

router.delete('/students/:id', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const studentId = req.params.id;
  try {
    await supabase.from('sessions').delete().eq('student_id', studentId);
    await supabase.from('students').delete().eq('id', studentId);
    await logAudit(req.user.fullName, req.user.role, 'ALUMNO_ELIMINADO', `Alumno ID ${studentId} eliminado.`);
    if (io) io.emit('dashboard_update', { type: 'STUDENT_DELETED', studentId });
    res.json({ success: true, message: 'Alumno eliminado permanentemente.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error eliminando alumno' });
  }
});

router.get('/students/:id/sessions', requireAuth, async (req, res) => {
  const studentId = req.params.id;
  try {
    const { data: sessions, error } = await supabase
      .from('sessions')
      .select('*')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ success: true, sessions: sessions || [] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error cargando historial de alumno' });
  }
});

router.put('/students/:id/info', requireAuth, requireOperatorOrAdmin, async (req, res) => {
  const studentId = req.params.id;
  const { fullName, enrollmentId } = req.body;

  if (!fullName || !fullName.trim() || !enrollmentId || !enrollmentId.trim()) {
    return res.status(400).json({ success: false, message: 'Nombre y matrícula son requeridos.' });
  }

  try {
    const cleanName = fullName.trim();
    const cleanEnrollment = enrollmentId.trim();

    const { error } = await supabase
      .from('students')
      .update({ full_name: cleanName, enrollment_id: cleanEnrollment })
      .eq('id', studentId);

    if (error) throw error;

    await logAudit(req.user.fullName, req.user.role, 'ALUMNO_INFO_ACTUALIZADA', `Información de alumno ID ${studentId} actualizada: ${cleanName} (${cleanEnrollment})`);

    if (io) io.emit('dashboard_update', { type: 'STUDENT_INFO_UPDATED', studentId, fullName: cleanName, enrollmentId: cleanEnrollment });
    res.json({ success: true, message: 'Información del alumno actualizada correctamente.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error actualizando información del alumno.' });
  }
});

router.post('/students/:id/permissions', requireAuth, async (req, res) => {
  const studentId = req.params.id;
  const { hoursGranted, reason } = req.body;
  const hours = parseFloat(hoursGranted);

  if (isNaN(hours) || hours <= 0 || !reason || !reason.trim()) {
    return res.status(400).json({ success: false, message: 'Horas y motivo son requeridos' });
  }

  try {
    const { data: student } = await supabase.from('students').select('*').eq('id', studentId).single();
    if (!student) return res.status(404).json({ success: false, message: 'Alumno no encontrado' });

    const newAcc = (student.accumulated_hours || 0) + hours;
    await supabase.from('students').update({ accumulated_hours: newAcc }).eq('id', studentId);
    await supabase.from('student_permissions').insert([{
      student_id: studentId,
      hours_granted: hours,
      reason: reason.trim(),
      granted_by: req.user.fullName
    }]);

    await checkMilestones({ ...student, accumulated_hours: newAcc });
    await logAudit(req.user.fullName, req.user.role, 'JUSTIFICANTE_OTORGADO', `Otorgadas +${hours}h a ${student.full_name}. Motivo: ${reason.trim()}`);
    if (io) io.emit('dashboard_update', { type: 'PERMISSION_GRANTED', studentId, hours });

    res.json({ success: true, message: `Justificante guardado. Se acreditaron +${hours}h a ${student.full_name}.` });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error procesando justificante' });
  }
});

// Redirección de raíz a dashboard
app.get('/', (req, res) => {
  res.redirect('/dashboard.html');
});

// Montar router en ambas rutas para compatibilidad Vercel Serverless
app.use('/api', router);
app.use('/', router);

if (io) {
  io.on('connection', (socket) => {
    socket.emit('qr_update', getCalculatedQrToken());
  });
}

if (require.main === module && !process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`\n==================================================`);
    console.log(`Servidor Supabase-Cloud iniciado en http://localhost:${PORT}`);
    console.log(`==================================================\n`);
  });
  setInterval(() => {
    autoCompleteExpiredSessions().catch(() => {});
  }, 15000);
}

module.exports = app;
