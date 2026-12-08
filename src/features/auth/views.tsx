import { Layout } from '../../presentation/views/layout'

export function LoginPage(props: { next: string; email?: string; error?: string }) {
  return (
    <Layout title="Log in">
      <h1>Secret Santa 🎅</h1>
      {props.error && <p class="error">{props.error}</p>}
      <form method="post" action="/login">
        <input type="hidden" name="next" value={props.next} />
        <label>
          Email
          <input type="email" name="email" value={props.email ?? ''} autocomplete="email" required autofocus />
        </label>
        <button class="primary" type="submit">Continue</button>
      </form>
      <p class="divider">or</p>
      <form method="post" action="/auth/google">
        <input type="hidden" name="next" value={props.next} />
        <button type="submit">Continue with Google</button>
      </form>
      <p class="muted">New here? Open your invite or party link first.</p>
    </Layout>
  )
}

export function CodePage(props: { email: string; next: string; error?: string }) {
  return (
    <Layout title="Enter your code">
      <h1>Check your email</h1>
      <p>
        If <strong>{props.email}</strong> can join, we've sent it a 6-digit code. Enter it below in this browser.
      </p>
      {props.error && <p class="error">{props.error}</p>}
      <form method="post" action="/login/verify">
        <input type="hidden" name="email" value={props.email} />
        <input type="hidden" name="next" value={props.next} />
        <label>
          Code
          <input name="otp" inputmode="numeric" pattern="[0-9]{6}" maxlength={6} autocomplete="one-time-code" required autofocus />
        </label>
        <label>
          Your name
          <input name="name" maxlength={60} autocomplete="name" required />
        </label>
        <button class="primary" type="submit">Continue</button>
      </form>
      <p class="muted">
        Codes expire after 5 minutes. <a href={`/login?next=${encodeURIComponent(props.next)}`}>Start again</a>
      </p>
    </Layout>
  )
}

export function CheckEmailPage(props: { email: string }) {
  return (
    <Layout title="Check your email">
      <h1>Check your email</h1>
      <p>
        We've sent a login link to <strong>{props.email}</strong>. It works once and expires in 15 minutes.
      </p>
    </Layout>
  )
}

/** The magic link lands here. Only the button's POST uses the token, so email scanners can't. */
export function ContinuePage(props: { token: string; next: string }) {
  return (
    <Layout title="Log in">
      <h1>Log in to Secret Santa</h1>
      <form method="post" action="/auth/continue">
        <input type="hidden" name="token" value={props.token} />
        <input type="hidden" name="next" value={props.next} />
        <button class="primary" type="submit">Continue</button>
      </form>
    </Layout>
  )
}

export function LinkExpiredPage() {
  return (
    <Layout title="Link expired">
      <h1>That link has expired</h1>
      <p>Login links work once and expire after 15 minutes.</p>
      <p>
        <a href="/login">Get a new one</a>
      </p>
    </Layout>
  )
}

export function AccountPage(props: {
  name: string
  email: string
  google: { email: string | null } | null
  notice?: string
  error?: string
}) {
  return (
    <Layout title="Your account">
      <p>
        <a href="/">← My parties</a>
      </p>
      <h1>Your account</h1>
      {props.notice && (
        <p>
          <strong>{props.notice}</strong>
        </p>
      )}
      {props.error && <p class="error">{props.error}</p>}
      <dl>
        <dt>Name</dt>
        <dd>{props.name}</dd>
      </dl>

      <h2>Ways to log in</h2>
      <dl>
        <dt>Email</dt>
        <dd>
          {props.email} <span class="muted">· we email you a link</span>
        </dd>
        <dt>Google</dt>
        <dd>{props.google ? (props.google.email ? `Linked: ${props.google.email}` : 'Linked') : 'Not linked'}</dd>
      </dl>
      {props.google ? (
        <form method="post" action="/account/google/unlink">
          <button type="submit">Unlink Google</button>
        </form>
      ) : (
        <>
          <p class="muted">Link a Google account to log in here with it too. Its address doesn't have to match {props.email}.</p>
          <form method="post" action="/account/google">
            <button type="submit">Link a Google account</button>
          </form>
        </>
      )}
    </Layout>
  )
}
