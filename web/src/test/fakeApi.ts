import { vi, type Mock } from "vitest";
import type { Api } from "../api/client.ts";
import {
  account,
  agentDefaults,
  claudeAccount,
  artifact,
  artifactContent,
  artifactDetail,
  commandList,
  device,
  github,
  installedPlugin,
  marketplace,
  NOW,
  pluginDetails,
  pixieDefaults,
  perfView,
  storageUsage,
  stuckSettings,
  usageSettings,
  voiceStatus,
  detail,
  diff,
  habit,
  habitRun,
  limits,
  usagePeriod,
  modelList,
  notificationSettings,
  pixie,
  repo,
  runStatus,
  session,
  team,
  claudeProvider,
  codexAccount,
  codexPlugins,
  configurationPage,
  copyPreview,
  releaseNotes,
  engineLimits,
  engineUpdates,
  projectConfiguration,
} from "./fixtures.ts";
import { foundModels, localServer } from "./accounts.ts";
import { defined } from "./defined.ts";

export type FakeApi = { [K in keyof Api]: Mock<Api[K]> };

/** Every API call resolves with a small, valid answer unless a test overrides it. */
export function fakeApi(): FakeApi {
  const fake: FakeApi = {
    redeem: vi.fn<Api["redeem"]>().mockResolvedValue({
      token: "t",
      device: {
        id: "d1",
        name: "iPhone",
        is_local: false,
        created_at: "2026-10-06T10:00:00Z",
        last_seen_at: null,
        revoked_at: null,
      },
    }),
    repos: vi.fn<Api["repos"]>().mockResolvedValue([repo("todo-ui")]),
    // The repo as the list has it, without counting a call to `repos`.
    repo: vi.fn<Api["repo"]>().mockImplementation(async (name) => {
      const listed = await defined(fake.repos.getMockImplementation())();
      return defined(listed.find((r) => r.name === name));
    }),
    registerRepo: vi.fn<Api["registerRepo"]>().mockResolvedValue(repo("todo-ui")),
    removeRepo: vi.fn<Api["removeRepo"]>().mockResolvedValue(null),
    updateRepo: vi.fn<Api["updateRepo"]>().mockResolvedValue(repo("todo-ui")),
    reorderRepos: vi.fn<Api["reorderRepos"]>().mockResolvedValue([repo("todo-ui")]),
    openRepo: vi.fn<Api["openRepo"]>().mockResolvedValue(null),
    editors: vi.fn<Api["editors"]>().mockResolvedValue({ installed: [], default: null }),
    setDefaultEditor: vi
      .fn<Api["setDefaultEditor"]>()
      .mockResolvedValue({ installed: [], default: null }),
    linkSuggestions: vi.fn<Api["linkSuggestions"]>().mockResolvedValue([]),
    createTrigger: vi.fn<Api["createTrigger"]>(),
    updateTrigger: vi.fn<Api["updateTrigger"]>(),
    deleteTrigger: vi.fn<Api["deleteTrigger"]>().mockResolvedValue(null),
    triggerActivity: vi.fn<Api["triggerActivity"]>().mockResolvedValue([]),
    sessions: vi.fn<Api["sessions"]>().mockResolvedValue([]),
    session: vi.fn<Api["session"]>().mockResolvedValue(detail()),
    sessionEvents: vi.fn<Api["sessionEvents"]>().mockResolvedValue([]),
    lastEventId: vi.fn<Api["lastEventId"]>().mockResolvedValue({ id: 0 }),
    createSession: vi.fn<Api["createSession"]>().mockResolvedValue(session({ id: "new" })),
    sendMessage: vi
      .fn<Api["sendMessage"]>()
      .mockResolvedValue({ ...session({ state: "running" }), queued_message: null }),
    interrupt: vi.fn<Api["interrupt"]>().mockResolvedValue(null),
    sideChat: vi.fn<Api["sideChat"]>().mockResolvedValue(null),
    sendSideChat: vi.fn<Api["sendSideChat"]>().mockImplementation((id, text) =>
      Promise.resolve({
        session_id: id,
        state: "running",
        messages: [{ id: "m1", role: "user", text, created_at: NOW, brought_back: false }],
        streaming_text: "",
        error: null,
        unread: false,
      }),
    ),
    stopSideChat: vi.fn<Api["stopSideChat"]>().mockImplementation((id) =>
      Promise.resolve({
        session_id: id,
        state: "idle",
        messages: [],
        streaming_text: "",
        error: null,
        unread: false,
      }),
    ),
    bringSideChatBack: vi
      .fn<Api["bringSideChatBack"]>()
      .mockResolvedValue({ ...session({ state: "running" }), queued_message: null }),
    closeSideChat: vi.fn<Api["closeSideChat"]>().mockResolvedValue(null),
    readSideChat: vi.fn<Api["readSideChat"]>().mockResolvedValue(null),
    openInClaudeCode: vi
      .fn<Api["openInClaudeCode"]>()
      .mockResolvedValue({ launcher: "terminal", warning: null }),
    stopTask: vi.fn<Api["stopTask"]>().mockResolvedValue(null),
    cancelQueued: vi.fn<Api["cancelQueued"]>().mockResolvedValue(null),
    sendNow: vi.fn<Api["sendNow"]>().mockResolvedValue(null),
    resumeLimit: vi.fn<Api["resumeLimit"]>().mockResolvedValue(session()),
    setAutopilot: vi.fn<Api["setAutopilot"]>().mockResolvedValue(session()),
    stopComputerUse: vi.fn<Api["stopComputerUse"]>().mockResolvedValue(session()),
    computerFrame: vi.fn<Api["computerFrame"]>().mockResolvedValue(new Blob(["png"])),
    artifactSettings: vi.fn<Api["artifactSettings"]>().mockResolvedValue({
      ask: true,
      ask_model: "haiku",
      ask_daily_limit: 20,
      ask_max_output_tokens: 1000,
    }),
    saveArtifactSettings: vi
      .fn<Api["saveArtifactSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    computerSettings: vi
      .fn<Api["computerSettings"]>()
      .mockResolvedValue({ enabled: false, pixies: false }),
    saveComputerSettings: vi
      .fn<Api["saveComputerSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    computerStatus: vi.fn<Api["computerStatus"]>().mockResolvedValue({
      enabled: false,
      kinds: [],
      accessibility: null,
      screen_recording: null,
    }),
    voiceStatus: vi.fn<Api["voiceStatus"]>().mockResolvedValue(voiceStatus()),
    installVoice: vi
      .fn<Api["installVoice"]>()
      .mockResolvedValue(voiceStatus({ state: "installing", step: "packages" })),
    removeVoice: vi
      .fn<Api["removeVoice"]>()
      .mockResolvedValue(voiceStatus({ state: "not_installed", download_mb: 325 })),
    saveVoiceModel: vi
      .fn<Api["saveVoiceModel"]>()
      .mockImplementation((model) => Promise.resolve(voiceStatus({ model: model ?? "small.en" }))),
    transcribe: vi.fn<Api["transcribe"]>().mockResolvedValue({ text: "run the tests" }),
    askComputerPermission: vi
      .fn<Api["askComputerPermission"]>()
      .mockResolvedValue({ granted: false }),
    outsideClients: vi.fn<Api["outsideClients"]>().mockResolvedValue([]),
    turnOnOutsideClient: vi.fn<Api["turnOnOutsideClient"]>(),
    turnOffOutsideClient: vi.fn<Api["turnOffOutsideClient"]>(),
    sessionCommands: vi.fn<Api["sessionCommands"]>().mockResolvedValue(commandList()),
    repoCommands: vi.fn<Api["repoCommands"]>().mockResolvedValue(commandList({ source: "repo" })),
    files: vi.fn<Api["files"]>().mockResolvedValue({ files: [] }),
    updateSession: vi.fn<Api["updateSession"]>().mockResolvedValue(session()),
    deleteSession: vi.fn<Api["deleteSession"]>().mockResolvedValue(null),
    search: vi.fn<Api["search"]>().mockResolvedValue({ hits: [], indexing: false }),
    claudeChat: vi.fn<Api["claudeChat"]>(),
    claudeChats: vi.fn<Api["claudeChats"]>().mockResolvedValue([]),
    claudeChatEvents: vi.fn<Api["claudeChatEvents"]>().mockResolvedValue([]),
    adoptClaudeChat: vi.fn<Api["adoptClaudeChat"]>(),
    setClaudeChatArchived: vi.fn<Api["setClaudeChatArchived"]>(),
    approvals: vi.fn<Api["approvals"]>().mockResolvedValue([]),
    resolveApproval: vi.fn<Api["resolveApproval"]>(),
    diff: vi.fn<Api["diff"]>().mockResolvedValue(diff()),
    approve: vi.fn<Api["approve"]>().mockResolvedValue(session({ state: "idle" })),
    claimSharedFile: vi.fn<Api["claimSharedFile"]>().mockResolvedValue(diff()),
    feedback: vi.fn<Api["feedback"]>().mockResolvedValue(session({ state: "running" })),
    ciFeedback: vi.fn<Api["ciFeedback"]>().mockResolvedValue(null),
    refreshPr: vi.fn<Api["refreshPr"]>().mockResolvedValue(session()),
    reviewFeedback: vi
      .fn<Api["reviewFeedback"]>()
      .mockResolvedValue({ ...session({ state: "running" }), queued_message: null }),
    setReviewAutoSend: vi.fn<Api["setReviewAutoSend"]>().mockResolvedValue(session()),
    issues: vi.fn<Api["issues"]>().mockResolvedValue({ available: true, show: "all", issues: [] }),
    rewindPreview: vi.fn<Api["rewindPreview"]>().mockResolvedValue({
      can_rewind: true,
      files_changed: ["app/form.tsx", "app/schema.ts"],
      insertions: 12,
      deletions: 3,
      error: null,
    }),
    rewind: vi.fn<Api["rewind"]>().mockResolvedValue({
      can_rewind: true,
      files_changed: ["app/form.tsx", "app/schema.ts"],
      insertions: 12,
      deletions: 3,
      error: null,
      restore: "code",
      text: null,
      attachments: [],
    }),
    fork: vi.fn<Api["fork"]>(),
    shell: vi.fn<Api["shell"]>(),
    remember: vi.fn<Api["remember"]>(),
    attachment: vi.fn<Api["attachment"]>(),
    namedFile: vi.fn<Api["namedFile"]>(),
    places: vi.fn<Api["places"]>().mockResolvedValue({ places: {} }),
    attachmentThere: vi.fn<Api["attachmentThere"]>(),
    run: vi.fn<Api["run"]>().mockResolvedValue(runStatus()),
    runControl: vi.fn<Api["runControl"]>().mockResolvedValue(runStatus()),
    runOutput: vi.fn<Api["runOutput"]>().mockResolvedValue({ folder: "/w/s1", text: "" }),
    merge: vi.fn<Api["merge"]>().mockResolvedValue(session({ state: "closed" })),
    setAutoMerge: vi.fn<Api["setAutoMerge"]>().mockResolvedValue(session()),
    restack: vi.fn<Api["restack"]>().mockResolvedValue(session()),
    writePrGuide: vi.fn<Api["writePrGuide"]>().mockResolvedValue(session()),
    postPrGuide: vi.fn<Api["postPrGuide"]>().mockResolvedValue(session()),
    uploadAttachment: vi.fn<Api["uploadAttachment"]>(),
    connectors: vi.fn<Api["connectors"]>().mockResolvedValue([]),
    usagePeriod: vi.fn<Api["usagePeriod"]>().mockResolvedValue(usagePeriod()),
    usageLimits: vi.fn<Api["usageLimits"]>().mockResolvedValue(limits()),
    refreshUsage: vi.fn<Api["refreshUsage"]>().mockResolvedValue(limits()),
    restartService: vi.fn<Api["restartService"]>().mockResolvedValue({ restarting: true }),
    updates: vi.fn<Api["updates"]>().mockResolvedValue(engineUpdates()),
    checkUpdates: vi.fn<Api["checkUpdates"]>().mockResolvedValue(engineUpdates()),
    relaunchUpdate: vi.fn<Api["relaunchUpdate"]>().mockResolvedValue({ restarting: true }),
    undoUpdate: vi.fn<Api["undoUpdate"]>().mockResolvedValue({ restarting: true }),
    dismissUpdateNotice: vi.fn<Api["dismissUpdateNotice"]>().mockResolvedValue(engineUpdates()),
    setup: vi.fn<Api["setup"]>().mockResolvedValue({ first_run: false, local_only: false }),
    finishSetup: vi
      .fn<Api["finishSetup"]>()
      .mockResolvedValue({ first_run: false, local_only: false }),
    setupChecks: vi.fn<Api["setupChecks"]>().mockResolvedValue({ checks: [] }),
    setupReport: vi.fn<Api["setupReport"]>().mockResolvedValue({
      path: "/home/me/.local/share/nest/reports/r.txt",
      text: "Nest report",
      issue_url: "https://github.com/yiorgospapadopoulos/nest/issues/new?title=Nest",
      attach_file: false,
    }),
    shareTailscale: vi.fn<Api["shareTailscale"]>().mockResolvedValue({
      id: "tailscale",
      title: "Tailscale and phone",
      state: "missing",
      message: "Nest is shared. Pair your phone.",
      detail: "computer.tailnet.ts.net",
      fix: null,
      importance: "optional",
      stage: "pair",
      rank: 3,
    }),
    health: vi.fn<Api["health"]>().mockResolvedValue({ status: "ok", version: "0.1.0" }),
    reportVisibility: vi.fn<Api["reportVisibility"]>().mockResolvedValue(null),
    vapidKey: vi.fn<Api["vapidKey"]>().mockResolvedValue({ public_key: "BAEC" }),
    subscribePush: vi.fn<Api["subscribePush"]>().mockResolvedValue(null),
    unsubscribePush: vi.fn<Api["unsubscribePush"]>().mockResolvedValue(null),
    testPush: vi.fn<Api["testPush"]>().mockResolvedValue({ sent: 1, failed: 0, removed: 0 }),
    pushStatus: vi.fn<Api["pushStatus"]>().mockResolvedValue({ devices: 0 }),
    notificationSettings: vi
      .fn<Api["notificationSettings"]>()
      .mockResolvedValue(notificationSettings()),
    saveNotificationSettings: vi
      .fn<Api["saveNotificationSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    models: vi.fn<Api["models"]>().mockResolvedValue(modelList()),
    // Claude only, as before Codex: tests that need Codex list it.
    providers: vi.fn<Api["providers"]>().mockResolvedValue({ providers: [claudeProvider()] }),
    engineLimits: vi.fn<Api["engineLimits"]>().mockResolvedValue(engineLimits()),
    refreshEngineUsage: vi.fn<Api["refreshEngineUsage"]>().mockResolvedValue(engineLimits()),
    codexAccount: vi.fn<Api["codexAccount"]>().mockResolvedValue(codexAccount()),
    codexLogout: vi
      .fn<Api["codexLogout"]>()
      .mockResolvedValue(codexAccount({ signed_in: false, email: null, plan: null })),
    saveEngineKey: vi.fn<Api["saveEngineKey"]>().mockResolvedValue({}),
    removeEngineKey: vi.fn<Api["removeEngineKey"]>().mockResolvedValue({}),
    installEngine: vi.fn<Api["installEngine"]>().mockResolvedValue({}),
    accounts: vi.fn<Api["accounts"]>().mockResolvedValue({ accounts: [] }),
    refreshAccounts: vi.fn<Api["refreshAccounts"]>().mockResolvedValue({ accounts: [] }),
    addAccount: vi.fn<Api["addAccount"]>(),
    signInAccount: vi.fn<Api["signInAccount"]>(),
    cancelAccountSignIn: vi.fn<Api["cancelAccountSignIn"]>().mockResolvedValue(null),
    signOutAccount: vi.fn<Api["signOutAccount"]>(),
    renameAccount: vi.fn<Api["renameAccount"]>(),
    activateAccount: vi.fn<Api["activateAccount"]>().mockResolvedValue({ accounts: [] }),
    removeAccount: vi.fn<Api["removeAccount"]>().mockResolvedValue({ accounts: [] }),
    bankedResets: vi.fn<Api["bankedResets"]>().mockResolvedValue({ available: 0, credits: [] }),
    useBankedReset: vi.fn<Api["useBankedReset"]>(),
    openLimitReset: vi.fn<Api["openLimitReset"]>().mockResolvedValue(null),
    localModels: vi
      .fn<Api["localModels"]>()
      .mockResolvedValue({ models: [], servers: [], engine: "claude", local_only: false }),
    findLocalModels: vi.fn<Api["findLocalModels"]>().mockResolvedValue(foundModels()),
    checkLocalServer: vi.fn<Api["checkLocalServer"]>(),
    addLocalModels: vi.fn<Api["addLocalModels"]>().mockResolvedValue({ models: [] }),
    removeLocalModel: vi.fn<Api["removeLocalModel"]>().mockResolvedValue(null),
    refreshLocalServer: vi.fn<Api["refreshLocalServer"]>().mockResolvedValue(localServer()),
    removeLocalServer: vi.fn<Api["removeLocalServer"]>().mockResolvedValue(null),
    setLocalEngine: vi.fn<Api["setLocalEngine"]>().mockResolvedValue(null),
    startLocalServer: vi.fn<Api["startLocalServer"]>().mockResolvedValue(null),
    localUsage: vi.fn<Api["localUsage"]>().mockResolvedValue({ today_tokens: 0, models: [] }),
    account: vi.fn<Api["account"]>().mockResolvedValue(account()),
    agentDefaults: vi.fn<Api["agentDefaults"]>().mockResolvedValue(agentDefaults()),
    saveAgentDefaults: vi
      .fn<Api["saveAgentDefaults"]>()
      .mockImplementation((defaults) => Promise.resolve(defaults)),
    pixies: vi.fn<Api["pixies"]>().mockResolvedValue([]),
    createPixie: vi.fn<Api["createPixie"]>().mockResolvedValue(pixie()),
    recommendedPixies: vi.fn<Api["recommendedPixies"]>().mockResolvedValue([]),
    addRecommendedPixie: vi.fn<Api["addRecommendedPixie"]>().mockResolvedValue(pixie()),
    draftPixie: vi.fn<Api["draftPixie"]>(),
    updatePixie: vi.fn<Api["updatePixie"]>().mockResolvedValue(pixie()),
    deletePixie: vi.fn<Api["deletePixie"]>().mockResolvedValue(null),
    reorderPixies: vi.fn<Api["reorderPixies"]>().mockResolvedValue([]),
    sendToPixie: vi
      .fn<Api["sendToPixie"]>()
      .mockResolvedValue(session({ pixie_id: "p1", repo: "pixie:p1" })),
    resetPixie: vi.fn<Api["resetPixie"]>().mockResolvedValue(pixie()),
    pixieFile: vi.fn<Api["pixieFile"]>().mockResolvedValue({ text: "", hash: "h" }),
    savePixieFile: vi.fn<Api["savePixieFile"]>().mockResolvedValue({ text: "", hash: "h" }),
    pixieNotes: vi.fn<Api["pixieNotes"]>().mockResolvedValue([]),
    pixieSkills: vi.fn<Api["pixieSkills"]>().mockResolvedValue([]),
    pixieActivity: vi.fn<Api["pixieActivity"]>().mockResolvedValue([]),
    searchPixie: vi.fn<Api["searchPixie"]>().mockResolvedValue([]),
    duplicatePixie: vi.fn<Api["duplicatePixie"]>().mockResolvedValue(pixie({ id: "p2" })),
    teams: vi.fn<Api["teams"]>().mockResolvedValue([]),
    createTeam: vi.fn<Api["createTeam"]>().mockResolvedValue(team()),
    updateTeam: vi.fn<Api["updateTeam"]>().mockResolvedValue(team()),
    deleteTeam: vi.fn<Api["deleteTeam"]>().mockResolvedValue(null),
    habits: vi.fn<Api["habits"]>().mockResolvedValue([]),
    createHabit: vi
      .fn<Api["createHabit"]>()
      .mockImplementation((pixieId, body) =>
        Promise.resolve(habit({ ...body, pixie_id: pixieId })),
      ),
    updateHabit: vi
      .fn<Api["updateHabit"]>()
      .mockImplementation((pixieId, id, body) =>
        Promise.resolve(habit({ ...body, id, pixie_id: pixieId })),
      ),
    deleteHabit: vi.fn<Api["deleteHabit"]>().mockResolvedValue(null),
    runHabit: vi.fn<Api["runHabit"]>().mockResolvedValue(habitRun({ outcome: "queued" })),
    habitRuns: vi.fn<Api["habitRuns"]>().mockResolvedValue([]),
    pixieReports: vi.fn<Api["pixieReports"]>().mockResolvedValue([]),
    readReport: vi.fn<Api["readReport"]>().mockResolvedValue(null),
    readPixieReports: vi.fn<Api["readPixieReports"]>().mockResolvedValue(null),
    pixieGroups: vi.fn<Api["pixieGroups"]>().mockResolvedValue({}),
    goals: vi.fn<Api["goals"]>().mockResolvedValue([]),
    sendAway: vi.fn<Api["sendAway"]>().mockResolvedValue([]),
    pixieCalls: vi.fn<Api["pixieCalls"]>().mockResolvedValue([]),
    agentTranscript: vi
      .fn<Api["agentTranscript"]>()
      .mockResolvedValue({ tool_use_id: "a1", prompt: null, messages: [], report: null }),
    branches: vi.fn<Api["branches"]>().mockResolvedValue({ branches: ["develop", "main"] }),
    branchMap: vi
      .fn<Api["branchMap"]>()
      .mockImplementation(() => Promise.reject(new Error("no branch map"))),
    selectPlace: vi.fn<Api["selectPlace"]>().mockResolvedValue(repo("todo-ui")),
    clearGonePlace: vi.fn<Api["clearGonePlace"]>().mockResolvedValue(repo("todo-ui")),
    refreshRemotes: vi.fn<Api["refreshRemotes"]>().mockResolvedValue({ remotes: [] }),
    trackRemoteBranch: vi.fn<Api["trackRemoteBranch"]>().mockResolvedValue({ branch: "main" }),
    storage: vi.fn<Api["storage"]>().mockResolvedValue(storageUsage()),
    storageSettings: vi
      .fn<Api["storageSettings"]>()
      .mockResolvedValue({ archive_after_days: null }),
    saveStorageSettings: vi
      .fn<Api["saveStorageSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    largeAttachments: vi.fn<Api["largeAttachments"]>().mockResolvedValue([]),
    deleteAttachment: vi.fn<Api["deleteAttachment"]>().mockResolvedValue(null),
    rebuildSearch: vi.fn<Api["rebuildSearch"]>().mockResolvedValue(null),
    perf: vi.fn<Api["perf"]>().mockResolvedValue(perfView()),
    runPerf: vi.fn<Api["runPerf"]>().mockResolvedValue(perfView()),
    clearPerf: vi.fn<Api["clearPerf"]>().mockResolvedValue(perfView()),
    usageSettings: vi.fn<Api["usageSettings"]>().mockResolvedValue(usageSettings()),
    saveUsageSettings: vi
      .fn<Api["saveUsageSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    stuckSettings: vi.fn<Api["stuckSettings"]>().mockResolvedValue(stuckSettings()),
    saveStuckSettings: vi
      .fn<Api["saveStuckSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    pixieDefaults: vi.fn<Api["pixieDefaults"]>().mockResolvedValue(pixieDefaults()),
    limitSettings: vi
      .fn<Api["limitSettings"]>()
      .mockResolvedValue({ can_push: false, max_spawned_chats: 7, keep_awake: true }),
    saveLimitSettings: vi
      .fn<Api["saveLimitSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    worktreeSettings: vi.fn<Api["worktreeSettings"]>().mockResolvedValue({
      folder: null,
      branch_prefix: "agent/",
      clean_merged: false,
      submodules: false,
    }),
    saveWorktreeSettings: vi
      .fn<Api["saveWorktreeSettings"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    savePixieDefaults: vi
      .fn<Api["savePixieDefaults"]>()
      .mockImplementation((settings) => Promise.resolve(settings)),
    github: vi.fn<Api["github"]>().mockResolvedValue(github()),
    checkGithub: vi.fn<Api["checkGithub"]>().mockResolvedValue(github()),
    claudeAccount: vi.fn<Api["claudeAccount"]>().mockResolvedValue(claudeAccount()),
    claudeLogout: vi
      .fn<Api["claudeLogout"]>()
      .mockResolvedValue(claudeAccount({ signed_in: false, email: null, plan: null })),
    installClaudeCode: vi.fn<Api["installClaudeCode"]>().mockResolvedValue(null),
    devices: vi
      .fn<Api["devices"]>()
      .mockResolvedValue([
        device({ id: "mac", name: "MacBook Air", is_local: true }),
        device({ id: "d1", name: "iPhone" }),
      ]),
    revokeDevice: vi.fn<Api["revokeDevice"]>().mockResolvedValue(null),
    pairingCode: vi
      .fn<Api["pairingCode"]>()
      .mockResolvedValue({ code: "ABCD2345", expires_at: "2026-10-06T10:10:00Z" }),
    releaseNotes: vi.fn<Api["releaseNotes"]>().mockResolvedValue(releaseNotes()),
    markReleaseNotesSeen: vi.fn<Api["markReleaseNotesSeen"]>().mockResolvedValue(releaseNotes()),
    plugins: vi.fn<Api["plugins"]>().mockResolvedValue([installedPlugin()]),
    marketplaces: vi.fn<Api["marketplaces"]>().mockResolvedValue([marketplace()]),
    addMarketplace: vi.fn<Api["addMarketplace"]>().mockResolvedValue(null),
    removeMarketplace: vi.fn<Api["removeMarketplace"]>().mockResolvedValue(null),
    availablePlugins: vi.fn<Api["availablePlugins"]>().mockResolvedValue([]),
    pluginDetails: vi.fn<Api["pluginDetails"]>().mockResolvedValue(pluginDetails()),
    installPlugin: vi.fn<Api["installPlugin"]>().mockResolvedValue(null),
    uninstallPlugin: vi.fn<Api["uninstallPlugin"]>().mockResolvedValue(null),
    setPluginEnabled: vi.fn<Api["setPluginEnabled"]>().mockResolvedValue(null),
    artifacts: vi.fn<Api["artifacts"]>().mockResolvedValue([]),
    artifactsUnseen: vi
      .fn<Api["artifactsUnseen"]>()
      .mockResolvedValue({ unseen: 0, unseen_by_repo: {} }),
    artifact: vi
      .fn<Api["artifact"]>()
      .mockImplementation((id) => Promise.resolve(artifactDetail({ id }))),
    artifactVersion: vi
      .fn<Api["artifactVersion"]>()
      .mockImplementation((id, version) =>
        Promise.resolve(artifactContent({ artifact_id: id, version })),
      ),
    markArtifactSeen: vi
      .fn<Api["markArtifactSeen"]>()
      .mockImplementation((id) => Promise.resolve(artifact({ id, seen: true }))),
    deleteArtifact: vi.fn<Api["deleteArtifact"]>().mockResolvedValue(null),
    artifactStorage: vi.fn<Api["artifactStorage"]>().mockResolvedValue({ items: {}, size: 0 }),
    writeArtifactStorage: vi.fn<Api["writeArtifactStorage"]>().mockResolvedValue({ size: 0 }),
    clearArtifactStorage: vi.fn<Api["clearArtifactStorage"]>().mockResolvedValue(null),
    askStatus: vi.fn<Api["askStatus"]>().mockResolvedValue({
      used: 0,
      limit: 20,
      remaining: 20,
      resets_at: null,
      enabled: true,
    }),
    askArtifact: vi.fn<Api["askArtifact"]>().mockResolvedValue({ text: "Hello", remaining: 19 }),
    saveArtifactVersion: vi
      .fn<Api["saveArtifactVersion"]>()
      .mockImplementation((_id, { base_version }) =>
        Promise.resolve({
          version: base_version + 1,
          title: "Options compared",
          size: 10,
          created_at: NOW,
          author: "user",
        }),
      ),
    configuration: vi.fn<Api["configuration"]>().mockResolvedValue(configurationPage()),
    configurationFile: vi
      .fn<Api["configurationFile"]>()
      .mockImplementation((path) =>
        Promise.resolve({ path, text: "# Instructions", version: "v1" }),
      ),
    writeConfigurationFile: vi
      .fn<Api["writeConfigurationFile"]>()
      .mockResolvedValue({ version: "v2" }),
    setUsesShared: vi.fn<Api["setUsesShared"]>().mockResolvedValue(configurationPage()),
    createSkill: vi.fn<Api["createSkill"]>().mockResolvedValue(configurationPage()),
    deleteSkill: vi.fn<Api["deleteSkill"]>().mockResolvedValue(configurationPage()),
    makeSkillShared: vi.fn<Api["makeSkillShared"]>().mockResolvedValue(configurationPage()),
    setCodexSkill: vi.fn<Api["setCodexSkill"]>().mockResolvedValue(configurationPage()),
    mcpServer: vi
      .fn<Api["mcpServer"]>()
      .mockResolvedValue({ transport: "http", url: "https://docs.example.com/mcp", headers: {} }),
    putMcpServer: vi.fn<Api["putMcpServer"]>().mockResolvedValue(configurationPage()),
    deleteMcpServer: vi.fn<Api["deleteMcpServer"]>().mockResolvedValue(configurationPage()),
    copyPreview: vi.fn<Api["copyPreview"]>().mockResolvedValue(copyPreview()),
    copyToShared: vi.fn<Api["copyToShared"]>().mockResolvedValue({
      summary: "Copied 1 skill to Shared",
      undo_id: "u1",
      page: configurationPage(),
    }),
    undoCopy: vi.fn<Api["undoCopy"]>().mockResolvedValue(configurationPage()),
    codexPlugins: vi.fn<Api["codexPlugins"]>().mockResolvedValue(codexPlugins()),
    installCodexPlugin: vi.fn<Api["installCodexPlugin"]>().mockResolvedValue(codexPlugins()),
    uninstallCodexPlugin: vi.fn<Api["uninstallCodexPlugin"]>().mockResolvedValue(codexPlugins()),
    codexMarketplaces: vi
      .fn<Api["codexMarketplaces"]>()
      .mockResolvedValue([{ name: "openai", path: null }]),
    addCodexMarketplace: vi
      .fn<Api["addCodexMarketplace"]>()
      .mockResolvedValue([{ name: "openai", path: null }]),
    removeCodexMarketplace: vi.fn<Api["removeCodexMarketplace"]>().mockResolvedValue([]),
    projectConfiguration: vi
      .fn<Api["projectConfiguration"]>()
      .mockResolvedValue(projectConfiguration()),
    putProjectMcpServer: vi
      .fn<Api["putProjectMcpServer"]>()
      .mockResolvedValue(projectConfiguration()),
    deleteProjectMcpServer: vi
      .fn<Api["deleteProjectMcpServer"]>()
      .mockResolvedValue(projectConfiguration()),
    createProjectSkill: vi
      .fn<Api["createProjectSkill"]>()
      .mockResolvedValue(projectConfiguration()),
  };
  return fake;
}
