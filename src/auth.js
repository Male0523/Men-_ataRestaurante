async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export async function fetchCsrfToken(fetchImpl = fetch) {
  const response = await fetchImpl('/api/auth/csrf/', {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('No fue posible preparar la autenticación.');
  }

  const data = await readJson(response);
  if (!data.csrfToken) {
    throw new Error('El servidor no proporcionó un token de seguridad.');
  }
  return data.csrfToken;
}

export async function fetchSessionInfo(fetchImpl = fetch) {
  const response = await fetchImpl('/api/auth/session/', {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('No se pudo verificar la sesión.');
  }

  return readJson(response);
}

export async function fetchAdminSession(fetchImpl = fetch) {
  const data = await fetchSessionInfo(fetchImpl);
  return Boolean(data.authenticated && data.is_staff && !data.must_change_password);
}

export async function loginAdmin(identifier, password, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const response = await fetchImpl('/api/auth/login/', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrfToken,
    },
    body: JSON.stringify({ username: identifier.trim(), password }),
  });
  const data = await readJson(response);

  if (!response.ok) {
    throw new Error(data.detail || data.error || 'No fue posible iniciar sesión.');
  }
  if (!data.authenticated || !data.is_staff) {
    throw new Error('Esta cuenta no tiene permisos de administrador.');
  }
  return data;
}

export async function logoutAdmin(fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const response = await fetchImpl('/api/auth/logout/', {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRFToken': csrfToken },
  });
  const data = await readJson(response);

  if (!response.ok || data.authenticated !== false) {
    throw new Error(data.detail || 'El servidor no confirmó el cierre de sesión.');
  }
}

export async function changePassword(input, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const response = await fetchImpl('/api/auth/password/change/', {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(input),
  });
  const data = await readJson(response);
  if (!response.ok) {
    const detail = data.detail || Object.values(data).flat().join(' ');
    throw new Error(detail || 'No se pudo cambiar la contraseña.');
  }
  return data;
}
