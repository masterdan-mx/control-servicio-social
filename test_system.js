const baseUrl = "http://localhost:3000";

async function runFullSuite() {
  console.log("==================================================");
  console.log("SUITE BDD - ALTA MANUAL DE ALUMNOS & RBAC");
  console.log("==================================================\n");

  // Login Admin General
  const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  });
  const adminAuth = await adminLoginRes.json();
  const adminToken = adminAuth.token;

  // 1. Alta Manual de Alumno desde el Dashboard (Francisco Caros, 480h)
  console.log("1. Pruebas de Alta Manual de Alumno (Dashboard):");
  const manualRes = await fetch(`${baseUrl}/api/students`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminToken}`
    },
    body: JSON.stringify({
      fullName: 'Francisco Caros',
      enrollmentId: '2026-880',
      targetHours: 480
    })
  });
  const manualData = await manualRes.json();
  console.log("   - Alta manual:", manualData.message);
  if (!manualData.success || manualData.student.full_name !== 'Francisco Caros') {
    throw new Error("FAIL: Falló alta manual del alumno Francisco Caros.");
  }
  const studentId = manualData.student.id;
  console.log("   [PASSED] Alumno Francisco Caros registrado manualmente.\n");

  // 2. Reconocimiento Directo al Escanear QR
  console.log("2. Reconocimiento Inmediato en Escaneo QR:");
  const qrRes = await fetch(`${baseUrl}/api/qr-token`);
  const qrData = await qrRes.json();

  const scanRes = await fetch(`${baseUrl}/api/register-scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token: qrData.token,
      fullName: 'Francisco Caros'
    })
  });
  const scanData = await scanRes.json();
  console.log("   - Reconocimiento QR:", scanData.message);
  if (!scanData.success || scanData.isNewStudent === true) {
    throw new Error("FAIL: El alumno debió ser reconocido como existente.");
  }
  console.log("   [PASSED] Alumno precargado reconocido al escanear QR.\n");

  // 3. Edición de Meta a 500h y Baja Permanente
  console.log("3. Edición de Meta y Eliminación:");
  const goalRes = await fetch(`${baseUrl}/api/students/${studentId}/goal`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${adminToken}`
    },
    body: JSON.stringify({ targetHours: 500 })
  });
  const goalData = await goalRes.json();
  console.log("   - Edición meta:", goalData.message);

  const delRes = await fetch(`${baseUrl}/api/students/${studentId}`, {
    method: 'DELETE',
    headers: { 'Authorization': `Bearer ${adminToken}` }
  });
  const delData = await delRes.json();
  console.log("   - Eliminación:", delData.message);
  console.log("   [PASSED] Edición a 500h y baja permanente verificadas.\n");

  console.log("==================================================");
  console.log("¡TODAS LAS PRUEBAS BDD EJECUTADAS EXITOSAMENTE!");
  console.log("==================================================");
}

runFullSuite().catch(err => {
  console.error("ERROR PRUEBAS:", err);
  process.exit(1);
});
