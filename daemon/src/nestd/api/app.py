import inspect
import logging
from collections.abc import AsyncGenerator, Awaitable, Callable, Sequence
from contextlib import asynccontextmanager

from fastapi import FastAPI

from nestd import __version__
from nestd.api.compression import RemoteGZipMiddleware
from nestd.api.cors import DesktopCorsMiddleware
from nestd.api.errors import install_error_handlers
from nestd.api.hosts import HostCheckMiddleware
from nestd.api.origins import CookieOriginMiddleware
from nestd.api.routes import (
    accounts,
    agents,
    approvals,
    artifacts,
    attachments,
    claude_chats,
    claude_code,
    clients,
    composer,
    computer,
    configuration,
    connectors,
    devices,
    engine,
    events,
    extensions,
    features,
    goals,
    health,
    issues,
    limits,
    local_apps,
    local_models,
    local_proxy,
    notifications,
    outside,
    pairing,
    perf,
    pixie_groups,
    pixie_reports,
    pixie_settings,
    pixie_teams,
    pixies,
    prs,
    push,
    release_notes,
    repos,
    review,
    runs,
    search,
    service,
    session_pixies,
    sessions,
    setup,
    storage,
    stuck,
    triggers,
    updates,
    usage,
    voice,
    worktrees,
)
from nestd.api.static import install_static
from nestd.context import AppContext
from nestd.perf.build import ready_ms
from nestd.perf.timing import TimingMiddleware
from nestd.service.restart import Restarter

logger = logging.getLogger(__name__)

type Stop = tuple[str, Callable[[], Awaitable[object] | None]]


def _stops(ctx: AppContext) -> list[Stop]:
    """What the daemon stops on its way out, in order."""
    token_socket, outside_socket = ctx.token_socket, ctx.outside_socket
    return [
        # First, so nothing asks for the token from a daemon that is going away.
        ("token socket", lambda: None if token_socket is None else token_socket.stop()),
        ("outside socket", lambda: None if outside_socket is None else outside_socket.stop()),
        ("perf", ctx.perf.stop),
        ("updates", ctx.updates.stop),
        ("configuration watcher", ctx.configuration_watcher.stop),
        ("archiver", ctx.archiver.stop),
        ("database upkeep", ctx.db_upkeep.stop),
        ("usage warnings", ctx.usage_warnings.stop),
        # Before the agents stop: the runs they cut off count as restarted (B42).
        ("GitHub triggers", ctx.github_triggers.stop),
        ("habit triggers", ctx.habit_triggers.stop),
        ("habit scheduler", ctx.habit_scheduler.stop),
        ("report back", ctx.report_back.stop),
        ("engine", ctx.engine.stop),
        ("stuck watcher", ctx.stuck.stop),
        ("search", ctx.search.stop),
        ("pull request monitor", ctx.prs.monitor.stop),
        ("usage refresher", ctx.usage_refresher.stop),
        ("review recheck", ctx.review_recheck.stop),
        ("merged worktrees", ctx.merged_worktrees.stop),
        ("branch watch", ctx.branch_watch.stop),
        ("Claude Code chats", ctx.claude_chats.stop),
        ("side chats", ctx.side_chats.shutdown),
        ("sessions", ctx.sessions.shutdown),
        ("guides", ctx.guides.shutdown),
        ("reactions", ctx.reactions.shutdown),
        ("pixie call runs", ctx.pixie_call_runs.shutdown),
        # After the agents, which may use the dev servers until they stop.
        ("dev servers", ctx.runs.shutdown),
        ("pull request adopter", ctx.pr_adopter.settled),
        ("notifications", ctx.notifications.stop),
        ("modules", ctx.modules.stop_all),
    ]


async def stop_each(stops: Sequence[Stop]) -> None:
    """Runs every stop in order; one that fails is logged and never skips the rest, so no
    agent, dev server or socket outlives the daemon (B177.0.2)."""
    for name, stop in stops:
        try:
            result = stop()
            if inspect.isawaitable(result):
                await result
        except Exception:
            logger.exception("stopping %s failed", name)


def create_app(ctx: AppContext, *, restart: Restarter, loops: bool = True) -> FastAPI:
    """`restart` ends the daemon process for `POST /api/service/restart`. Without `loops`,
    the services that poll on a timer are not started, so tests drive them directly.
    """

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None]:
        await ctx.devices.ensure_local_device()
        await ctx.sessions.recover()
        await ctx.guides.recover()
        await ctx.reactions.helpers_lost(await ctx.tracking.stop_stale())
        await ctx.pixie_calls.stop_stale()
        # After the sessions: a background call's caller hears it was interrupted (B112).
        await ctx.pixie_call_runs.recover()
        # Stored defaults that left choices to the engines become concrete (B94).
        await ctx.settle_defaults()
        if ctx.token_socket is not None:
            await ctx.token_socket.start()
        if ctx.outside_socket is not None:
            await ctx.outside_socket.start()
        try:
            await ctx.modules.start_enabled(ctx.settings.modules.enabled, ctx)
            await ctx.notifications.start()
            if loops:
                await ctx.claude_chats.start()
                await ctx.branch_watch.start()
                await ctx.merged_worktrees.start()
                await ctx.review_recheck.start()
                await ctx.usage_refresher.start()
                await ctx.prs.monitor.start()
                await ctx.search.start()
                await ctx.stuck.start()
                await ctx.engine.start()
            # Once what the cut-off chats waited on is settled, and the watchers of their
            # turns run, before the habits pick up their runs: they carry on (B177.1).
            await ctx.sessions.carry_on.start()
            await ctx.report_back.start()
            if loops:
                await ctx.habit_scheduler.start()
            await ctx.habit_triggers.start()
            if loops:
                await ctx.github_triggers.start()
                await ctx.sessions.start()
                await ctx.archiver.start()
                await ctx.db_upkeep.start()
            await ctx.usage_warnings.start()
            if loops:
                await ctx.configuration_watcher.start()
                await ctx.updates.start()
            # Last, so the start's time covers everything before serving (B115).
            await ctx.perf.started(ready_ms())
            yield
        finally:
            await stop_each(_stops(ctx))

    app = FastAPI(
        title="Nest",
        version=__version__,
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.ctx = ctx
    app.state.restart = restart
    app.add_middleware(RemoteGZipMiddleware)
    app.add_middleware(CookieOriginMiddleware)
    # Inside the host check, so a refused host never gets CORS headers.
    app.add_middleware(DesktopCorsMiddleware, allowed=lambda: ctx.settings.server.allowed_origins)
    app.add_middleware(HostCheckMiddleware, allowed=lambda: ctx.settings.server.allowed_hosts)
    # Outside the host check: a refused request has no route, so it is not timed.
    app.add_middleware(TimingMiddleware, timings=ctx.perf_timings)
    install_error_handlers(app)
    for module in (
        health,
        pairing,
        devices,
        events,
        repos,
        attachments,
        sessions,
        runs,
        goals,
        session_pixies,
        pixie_groups,
        composer,
        pixie_settings,
        pixies,
        pixie_teams,
        pixie_reports,
        artifacts,
        claude_chats,
        search,
        review,
        prs,
        issues,
        approvals,
        connectors,
        usage,
        storage,
        stuck,
        limits,
        computer,
        voice,
        worktrees,
        engine,
        agents,
        clients,
        local_apps,
        local_models,
        setup,
        push,
        notifications,
        service,
        updates,
        accounts,
        claude_code,
        extensions,
        configuration,
        features,
        release_notes,
        perf,
        triggers,
    ):
        app.include_router(module.router)
    app.include_router(outside.router)
    app.include_router(outside.settings_router)
    # The engines reach local models' servers through it (B106); not under device auth.
    app.include_router(local_proxy.router)
    local_proxy.configure(
        app,
        resolve=ctx.local.resolve,
        key=ctx.local.translator_key,
        transport=ctx.local.transport,
        machine=ctx.platform.machine_noun,
    )
    # Last, so every /api route matches first.
    install_static(app, ctx.paths.web_dist)
    # Settings > Performance loads what the apps load from this app, in-process (B115).
    ctx.perf_fetch.attach(app)
    return app
