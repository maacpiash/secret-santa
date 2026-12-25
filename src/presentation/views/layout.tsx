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
import { tryGetContext } from 'hono/context-storage'
import type { Child } from 'hono/jsx'
import { isPlatformOwner, isPlatformRole } from '../../domain/types'
import type { AppEnv } from '../app-env'

/** `head`: anything a page adds to <head>, e.g. the editor's scripts. */
export function Layout({ title, head, children }: { title?: string; head?: Child; children: Child }) {
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="robots" content="noindex" />
				<title>{title ? `${title} · Secret Santa` : 'Secret Santa'}</title>
				{/* A static asset (public/), not an inline <style>: the CSP only allows styles from this site. */}
				<link rel="stylesheet" href="/styles.css" />
				<link rel="icon" href="/favicon.ico" />
				{head}
			</head>
			<body>
				<SiteHeader />
				<main>{children}</main>
			</body>
		</html>
	)
}

/**
 * On every page someone logged in sees: who they are, and buttons for their account, the Platform
 * pages (the platform owner only) and logging out.
 * It reads the user from the request (contextStorage in src/index.tsx), so pages don't pass it.
 */
function SiteHeader() {
	const user = tryGetContext<AppEnv>()?.var.user
	if (!user) return null
	const platformOwner = isPlatformRole(user.role) && isPlatformOwner(user.role)
	return (
		<header class="site-header">
			<div class="site-header-inner">
				<span class="logged-in-as" title={user.name}>
					Logged in as <strong>{user.name}</strong>
				</span>
				<nav class="site-header-actions" aria-label="Account">
					<a href="/account" class="icon-button" aria-label="Your account" title="Your account">
						👤
					</a>
					{/* The platform feature's page. */}
					{platformOwner && (
						<a href="/platform" class="icon-button" aria-label="Platform" title="Platform">
							🛠️
						</a>
					)}
					{/* Confirmed in a dialog; without the Popover API, the button logs out straight away. */}
					<form method="post" action="/logout" class="inline without-popover">
						<button type="submit" class="icon-button" aria-label="Log out" title="Log out">
							🚪
						</button>
					</form>
					<button
						type="button"
						class="icon-button with-popover"
						popovertarget="logout-dialog"
						aria-label="Log out"
						title="Log out"
					>
						🚪
					</button>
					<dialog id="logout-dialog" popover="auto" aria-labelledby="logout-dialog-title">
						<h2 id="logout-dialog-title">Are you sure you want to log out?</h2>
						<form method="post" action="/logout">
							<button class="primary" type="submit">
								Log out
							</button>
						</form>
						<button type="button" popovertarget="logout-dialog" popovertargetaction="hide">
							Stay logged in
						</button>
					</dialog>
				</nav>
			</div>
		</header>
	)
}
