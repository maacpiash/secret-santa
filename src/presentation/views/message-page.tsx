/*
 * Secret Santa: a web app for running Secret Santa gift swaps, with private draws.
 * Copyright (C) 2026  Mohammad Abdul Ahad Chowdhury
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
import { Layout } from './layout'

/** A simple full-page message: errors, dead links, "you can't do that". */
export function MessagePage(props: { title: string; message: string; backTo?: string }) {
	return (
		<Layout title={props.title}>
			<h1>{props.title}</h1>
			<p>{props.message}</p>
			<p>
				{/* backTo is always a path a route builds (/parties/…), never input, so never javascript:. */}
				{/* nosemgrep: react-href-var */}
				<a href={props.backTo ?? '/'}>{props.backTo ? 'Go back' : 'Go to my parties'}</a>
			</p>
		</Layout>
	)
}
