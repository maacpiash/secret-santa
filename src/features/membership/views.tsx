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

export function LeavePage(props: { partyId: string; name: string; isOwner: boolean; isPending: boolean }) {
  const back = `/parties/${props.partyId}`
  if (props.isPending) {
    return (
      <Layout title={`Withdraw from ${props.name}`}>
        <h1>Withdraw your request to join {props.name}?</h1>
        <p class="muted">To ask again later, you'll need a host to add you.</p>
        <form method="post" action={`${back}/leave`}>
          <button class="primary" type="submit">
            Withdraw my request
          </button>
        </form>
        <p>
          <a href={back}>Keep my request</a>
        </p>
      </Layout>
    )
  }
  return (
    <Layout title={`Leave ${props.name}`}>
      <h1>Leave {props.name}?</h1>
      <p>You won't be in the draw.{props.isOwner && " You'll stop being a host, too."}</p>
      <p class="muted">To come back later, you'll need a host to add you again.</p>
      <form method="post" action={`${back}/leave`}>
        <button class="primary" type="submit">
          Leave the party
        </button>
      </form>
      <p>
        <a href={back}>Stay in the party</a>
      </p>
    </Layout>
  )
}
