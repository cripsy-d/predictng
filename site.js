function destination() {
  try {
    const next = new URL(new URLSearchParams(location.search).get('next') || '/index.html', location.origin)
    if (next.origin !== location.origin || next.pathname !== '/index.html') return '/index.html'
    return next.pathname + next.hash
  } catch { return '/index.html' }
}
const shell = document.querySelector('[data-auth-shell]')
const feedback = document.querySelector('[data-auth-feedback]')
function selectMode(mode) {
  if (!shell) return
  shell.dataset.mode = mode
  document.querySelectorAll('[data-auth-mode-choice]').forEach(button => {
    const active = button.dataset.authModeChoice === mode
    button.classList.toggle('active', active)
    button.setAttribute('aria-selected', String(active))
    button.tabIndex = active ? 0 : -1
  })
  document.querySelectorAll('[data-auth-panel]').forEach(panel => { panel.hidden = panel.dataset.authPanel !== mode })
}
selectMode(new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'signin')
document.querySelectorAll('[data-auth-mode-choice]').forEach(button => {
  button.addEventListener('click', () => selectMode(button.dataset.authModeChoice))
  button.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const other = document.querySelector('[data-auth-mode-choice="' + (button.dataset.authModeChoice === 'signin' ? 'signup' : 'signin') + '"]')
    selectMode(other.dataset.authModeChoice); other.focus()
  })
})
document.querySelectorAll('[data-auth-form]').forEach(form => {
  form.addEventListener('submit', async event => {
    event.preventDefault()
    const body = Object.fromEntries(new FormData(form))
    const register = form.dataset.authForm === 'register'
    if (register && body.password !== body.confirmPassword) { feedback.textContent = 'Passwords do not match.'; return }
    const button = form.querySelector('[type="submit"]')
    button.disabled = true
    feedback.textContent = register ? 'Creating your account…' : 'Signing in…'
    try {
      const response = await fetch(register ? '/api/auth/register' : '/api/auth/login', {
        method:'POST', credentials:'include', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Account request failed.')
      location.assign(destination())
    } catch (error) { feedback.textContent = error.message; button.disabled = false }
  })
})
