import { Layout } from '../../presentation/views/layout'

/** Share-link landing. Logged out: log in or sign up first (the join cookie is already set). */
export function JoinPage(props: { partyName: string; token: string; userName: string | null }) {
  const here = `/p/${props.token}`
  return (
    <Layout title={`Join ${props.partyName}`}>
      <h1>{props.partyName} 🎁</h1>
      <p>You've been invited to join this Secret Santa.</p>
      {props.userName ? (
        <>
          <form method="post" action={here}>
            <button class="primary" type="submit">
              Ask to join
            </button>
          </form>
          <p class="muted">
            Logged in as {props.userName}. A host will approve you before the draw.
          </p>
        </>
      ) : (
        <>
          <p>
            <a class="button primary" href={`/login?next=${encodeURIComponent(here)}`}>
              Log in or sign up to join
            </a>
          </p>
          <p class="muted">New here? Use this browser to sign up, and you'll come back to this page.</p>
        </>
      )}
    </Layout>
  )
}
