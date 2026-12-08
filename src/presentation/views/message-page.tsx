import { Layout } from './layout'

/** A simple full-page message: errors, dead links, "you can't do that". */
export function MessagePage(props: { title: string; message: string; backTo?: string }) {
  return (
    <Layout title={props.title}>
      <h1>{props.title}</h1>
      <p>{props.message}</p>
      <p>
        <a href={props.backTo ?? '/'}>{props.backTo ? 'Go back' : 'Go to my parties'}</a>
      </p>
    </Layout>
  )
}
