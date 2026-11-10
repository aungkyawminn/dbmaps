<template>
  <div class="flex-1 flex flex-col overflow-hidden bg-white dark:bg-slate-800/95">
    <!-- Agent Header & Credit Status -->
    <div class="px-3.5 py-2.5 bg-gradient-to-r from-indigo-600/10 via-purple-600/10 to-blue-600/10 dark:from-indigo-950/60 dark:via-purple-950/50 dark:to-blue-950/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
      <div class="flex items-center gap-2">
        <div class="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-600 via-purple-600 to-blue-600 flex items-center justify-center text-white shadow-xs shrink-0">
          <Sparkles class="w-3.5 h-3.5 text-amber-300" />
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-bold text-slate-900 dark:text-white text-xs">Presto AI Agent</span>
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" title="Agent Online"></span>
          </div>
          <p class="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
            Interactive Schema Architect
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1.5">
        <button
          v-if="messages.length > 1"
          @click="resetConversation"
          class="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded-lg transition cursor-pointer"
          title="Clear agent conversation"
        >
          <RotateCcw class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Credit Balance Bar (Signed-in Users) -->
    <div
      v-if="state.currentUser?.isLoggedIn"
      class="px-3.5 py-1.5 bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between text-[11px] shrink-0"
    >
      <div class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
        <Zap class="w-3 h-3 text-amber-500 shrink-0" />
        <span>Credits:</span>
        <strong class="font-mono text-indigo-600 dark:text-indigo-400">{{ (state.userProfile?.creditsRemaining || 0).toLocaleString() }}</strong>
        <span class="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold uppercase bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
          {{ state.userProfile?.tier || 'free' }}
        </span>
      </div>
      <button
        v-if="isUpgradeCreditsEnabled"
        @click="state.modals.billing = true"
        class="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer"
      >
        <span>Top Up</span>
        <ExternalLink class="w-2.5 h-2.5" />
      </button>
    </div>

    <!-- Guest Sign-In Gate -->
    <div v-if="!state.currentUser?.isLoggedIn" class="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center space-y-4">
      <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-blue-600 flex items-center justify-center shadow-lg shadow-indigo-500/20 text-white">
        <Sparkles class="w-6 h-6 text-amber-300 animate-pulse" />
      </div>
      <div class="space-y-1.5">
        <h4 class="text-sm font-bold text-slate-900 dark:text-white">
          Unlock Presto AI Agent
        </h4>
        <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Chat with Presto right from your sidebar to design new schemas, extend active diagrams, or inspect &amp; fix relationships with an interactive approval stage.
        </p>
      </div>

      <div class="w-full space-y-2 text-left text-[11px]">
        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center gap-2.5">
          <Sparkles class="w-4 h-4 text-indigo-500 shrink-0" />
          <div>
            <div class="font-bold text-slate-800 dark:text-slate-200">Create &amp; Extend Diagrams</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400">Generate normalized tables &amp; foreign keys</div>
          </div>
        </div>
        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center gap-2.5">
          <Wrench class="w-4 h-4 text-emerald-500 shrink-0" />
          <div>
            <div class="font-bold text-slate-800 dark:text-slate-200">Fix &amp; Refactor Existing ERD</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400">Review proposed changes before applying</div>
          </div>
        </div>
      </div>

      <button
        @click="handleSignIn"
        :disabled="state.isLoggingIn"
        class="w-full py-2.5 px-4 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 shadow-md cursor-pointer disabled:opacity-60"
      >
        <Loader2 v-if="state.isLoggingIn" class="w-4 h-4 animate-spin" />
        <Sparkles v-else class="w-4 h-4 text-amber-300" />
        <span>{{ state.isLoggingIn ? 'Connecting...' : 'Sign in with Google (50k Free Credits)' }}</span>
      </button>
    </div>

    <!-- Authenticated Interactive Agent Workspace -->
    <template v-else>
      <!-- Agent Mode & Dialect Selector Bar -->
      <div class="p-2.5 bg-slate-50/70 dark:bg-slate-900/40 border-b border-slate-200/80 dark:border-slate-700/70 space-y-2 shrink-0">
        <!-- 3-Way Agent Action Mode Selector -->
        <div class="grid grid-cols-3 gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700/80">
          <button
            type="button"
            @click="selectMode('extend')"
            class="py-1.5 px-1.5 rounded-md text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
            :class="mode === 'extend'
              ? 'bg-white dark:bg-slate-800 text-purple-600 dark:text-purple-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'"
            title="Add or modify feature tables while keeping all existing tables intact"
          >
            <Layers class="w-3 h-3 shrink-0" />
            <span>Add / Extend</span>
          </button>
          <button
            type="button"
            @click="selectMode('fix')"
            class="py-1.5 px-1.5 rounded-md text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
            :class="mode === 'fix'
              ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'"
            title="Inspect, fix, normalize, or edit existing tables without losing data"
          >
            <Wrench class="w-3 h-3 shrink-0" />
            <span>Fix / Edit</span>
          </button>
          <button
            type="button"
            @click="selectMode('new')"
            class="py-1.5 px-1.5 rounded-md text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer"
            :class="mode === 'new'
              ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'"
            title="Generate a separate brand-new database project from scratch"
          >
            <PlusCircle class="w-3 h-3 shrink-0" />
            <span>New Project</span>
          </button>
        </div>

        <!-- Target Context & Dialect Row -->
        <div class="flex items-center justify-between gap-2 text-[10px]">
          <div class="flex items-center gap-1 text-slate-500 dark:text-slate-400 truncate">
            <span v-if="mode === 'new'">Target: <strong class="text-slate-700 dark:text-slate-200">Separate New Project</strong></span>
            <span v-else class="truncate">Merge into: <strong class="text-indigo-600 dark:text-indigo-400">{{ activeProject?.name || 'Current Schema' }}</strong> ({{ activeProject?.tables?.length || 0 }} tbls kept)</span>
          </div>

          <select
            v-model="dialect"
            class="px-2 py-0.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-mono text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-500 shrink-0"
          >
            <option value="postgres">PostgreSQL</option>
            <option value="mysql">MySQL</option>
            <option value="sqlite">SQLite</option>
            <option value="mssql">SQL Server</option>
            <option value="snowflake">Snowflake</option>
          </select>
        </div>
      </div>

      <!-- Conversation Thread & Approval Cards -->
      <div ref="chatContainerRef" class="flex-1 overflow-y-auto p-3 space-y-3">
        <div
          v-for="msg in messages"
          :key="msg.id"
          class="flex flex-col"
          :class="msg.role === 'user' ? 'items-end' : 'items-start'"
        >
          <!-- Role Header -->
          <div class="flex items-center gap-1.5 mb-1 px-0.5 text-[10px] text-slate-400">
            <template v-if="msg.role === 'agent'">
              <Sparkles class="w-3 h-3 text-indigo-500" />
              <span class="font-bold text-slate-600 dark:text-slate-300">Presto Agent</span>
            </template>
            <template v-else>
              <span class="font-semibold text-slate-500">You</span>
              <span class="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-[9px] font-mono uppercase">
                {{ msg.mode === 'extend' ? 'add / extend' : msg.mode }}
              </span>
            </template>
            <span>&bull;</span>
            <span>{{ msg.time }}</span>
          </div>

          <!-- User Prompt Bubble -->
          <div
            v-if="msg.role === 'user'"
            class="max-w-[90%] px-3 py-2 rounded-2xl rounded-tr-xs bg-indigo-600 text-white text-xs leading-relaxed shadow-xs break-words"
          >
            {{ msg.text }}
          </div>

          <!-- Agent Response Bubble -->
          <div
            v-else
            class="w-full rounded-2xl rounded-tl-xs border p-3 space-y-2.5 text-xs leading-relaxed shadow-xs"
            :class="msg.isError
              ? 'bg-red-50/90 dark:bg-red-950/40 border-red-200 dark:border-red-800/80 text-red-700 dark:text-red-300'
              : 'bg-slate-50 dark:bg-slate-900/90 border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'"
          >
            <p class="whitespace-pre-line">{{ msg.text }}</p>

            <!-- Quick Starter Prompts inside Welcome Message -->
            <div v-if="msg.isWelcome" class="pt-1 space-y-1.5">
              <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {{ mode === 'fix' ? 'Quick Fix & Audit Prompts:' : (mode === 'extend' ? 'Quick Add / Extend Prompts:' : 'Quick New Schema Prompts:') }}
              </div>
              <div class="flex flex-col gap-1.5">
                <button
                  v-for="(chip, cIdx) in activeQuickPrompts"
                  :key="cIdx"
                  @click="useSamplePrompt(chip)"
                  class="px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200/80 dark:border-slate-700 rounded-xl text-[11px] text-left text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition flex items-center gap-2 cursor-pointer"
                >
                  <Wand2 class="w-3 h-3 text-indigo-500 shrink-0" />
                  <span class="truncate">{{ chip.label }}</span>
                </button>
              </div>
            </div>

            <!-- Interactive Schema Proposal & Approval Stage Card -->
            <div
              v-if="msg.proposal"
              class="mt-2 rounded-xl border overflow-hidden transition-all"
              :class="[
                msg.status === 'approved'
                  ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                  : msg.status === 'rejected'
                    ? 'bg-slate-100/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 opacity-65'
                    : 'bg-white dark:bg-slate-800 border-indigo-300 dark:border-indigo-700 shadow-sm'
              ]"
            >
              <!-- Proposal Header -->
              <div class="px-3 py-2 bg-slate-100/80 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 truncate">
                  <span
                    class="w-2 h-2 rounded-full shrink-0"
                    :class="msg.status === 'approved' ? 'bg-emerald-500' : (msg.status === 'rejected' ? 'bg-slate-400' : 'bg-amber-500 animate-pulse')"
                  ></span>
                  <span class="font-bold text-slate-800 dark:text-slate-100 text-[11px] truncate">
                    {{ msg.proposal.schemaName || 'Proposed Schema' }}
                  </span>
                </div>
                <span
                  class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase shrink-0"
                  :class="[
                    msg.status === 'approved'
                      ? 'bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300'
                      : msg.status === 'rejected'
                        ? 'bg-slate-200 dark:bg-slate-700 text-slate-500'
                        : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border border-amber-300/60 dark:border-amber-800'
                  ]"
                >
                  {{ msg.status === 'approved' ? 'Approved & Applied' : (msg.status === 'rejected' ? 'Discarded' : 'Awaiting Approval') }}
                </span>
              </div>

              <!-- Proposal Metrics & Diff Summary -->
              <div class="p-2.5 space-y-2 text-[11px]">
                <div class="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  <span>Mode: <strong class="uppercase text-indigo-600 dark:text-indigo-400">{{ msg.mode === 'extend' ? 'Add / Merge' : msg.mode }}</strong></span>
                  <span>{{ msg.proposal.tables?.length || 0 }} Tables &bull; {{ msg.proposal.relationships?.length || 0 }} Refs</span>
                </div>

                <!-- Non-Destructive Preservation Banner -->
                <div
                  v-if="msg.mode !== 'new' && (activeProject?.tables?.length || 0) > 0"
                  class="px-2 py-1.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                >
                  <CheckCircle2 class="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>
                    <strong>Non-destructive merge:</strong> All {{ activeProject?.tables?.length || 0 }} existing tables in <strong>{{ activeProject?.name }}</strong> will be preserved.
                  </span>
                </div>

                <!-- Bullet Changes Summary from Agent -->
                <ul v-if="msg.proposal.changesSummary?.length" class="space-y-1 pl-1">
                  <li
                    v-for="(item, sIdx) in msg.proposal.changesSummary.slice(0, 5)"
                    :key="sIdx"
                    class="flex items-start gap-1.5 text-[11px] text-slate-600 dark:text-slate-300"
                  >
                    <CheckCircle2 class="w-3 h-3 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{{ item }}</span>
                  </li>
                </ul>

                <!-- Collapsible Tables & Columns Preview -->
                <div class="space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                  <div class="flex items-center justify-between">
                    <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Proposed Tables</span>
                    <button
                      type="button"
                      @click="msg.showDetails = !msg.showDetails"
                      class="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {{ msg.showDetails ? 'Hide Columns' : 'Inspect Columns' }}
                    </button>
                  </div>

                  <div class="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                    <div
                      v-for="tbl in msg.proposal.tables"
                      :key="tbl.name"
                      class="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700/70"
                    >
                      <div class="flex items-center justify-between gap-1">
                        <div class="flex items-center gap-1.5 truncate">
                          <span class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: tbl.headerColor || '#3b82f6' }"></span>
                          <span class="font-mono font-bold text-slate-700 dark:text-slate-200 text-[11px] truncate">{{ tbl.name }}</span>
                          <span
                            v-if="msg.mode !== 'new'"
                            class="px-1 py-0.2 rounded text-[8px] font-mono font-bold uppercase shrink-0"
                            :class="isExistingTableInActiveProject(tbl.name)
                              ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'"
                          >
                            {{ isExistingTableInActiveProject(tbl.name) ? '~ Update' : '+ New' }}
                          </span>
                        </div>
                        <span class="text-[10px] font-mono text-slate-400 shrink-0">{{ tbl.columns?.length || 0 }} cols</span>
                      </div>

                      <!-- Expanded Column List -->
                      <div v-if="msg.showDetails && tbl.columns?.length" class="mt-1.5 pl-3 border-l-2 border-slate-200 dark:border-slate-700 space-y-0.5">
                        <div
                          v-for="col in tbl.columns"
                          :key="col.name"
                          class="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400"
                        >
                          <div class="flex items-center gap-1 truncate">
                            <span v-if="col.pk || col.isPk" class="text-[8px] px-1 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-bold">PK</span>
                            <span v-if="col.fk || col.isFk" class="text-[8px] px-1 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-bold">FK</span>
                            <span class="text-slate-700 dark:text-slate-300 truncate">{{ col.name }}</span>
                          </div>
                          <span class="text-slate-400 shrink-0 ml-1">{{ col.type }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Approval Stage Action Buttons -->
                <div v-if="msg.status === 'pending'" class="pt-2 space-y-1.5">
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      @click="approveProposal(msg, msg.mode)"
                      :disabled="isApplying"
                      class="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold rounded-lg text-[11px] transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                    >
                      <Check class="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>{{ msg.mode === 'new' ? 'Approve & Create New Project' : `Approve & Merge into '${activeProject?.name || 'Diagram'}'` }}</span>
                    </button>
                    <button
                      type="button"
                      @click="rejectProposal(msg)"
                      :disabled="isApplying"
                      class="py-2 px-2.5 bg-slate-200/80 dark:bg-slate-700 hover:bg-rose-100 dark:hover:bg-rose-950/70 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-300 font-semibold rounded-lg text-[11px] transition cursor-pointer"
                      title="Discard this proposal"
                    >
                      <X class="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <!-- Secondary safety option so user can always choose Merge vs New Project -->
                  <div v-if="(activeProject?.tables?.length || 0) > 0" class="flex items-center justify-center">
                    <button
                      v-if="msg.mode === 'new'"
                      type="button"
                      @click="approveProposal(msg, 'extend')"
                      :disabled="isApplying"
                      class="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Or merge into current '{{ activeProject?.name }}' diagram without replacing existing tables &rarr;
                    </button>
                    <button
                      v-else
                      type="button"
                      @click="approveProposal(msg, 'new')"
                      :disabled="isApplying"
                      class="text-[10px] font-medium text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Or create as a separate new project instead
                    </button>
                  </div>
                </div>

                <!-- Re-apply option if already approved or rejected -->
                <div v-else class="pt-1 flex items-center justify-between text-[10px] text-slate-400">
                  <span>{{ msg.status === 'approved' ? 'Applied to diagram canvas.' : 'Proposal discarded.' }}</span>
                  <button
                    type="button"
                    @click="approveProposal(msg, msg.mode)"
                    class="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                  >
                    {{ msg.status === 'approved' ? 'Apply Again' : 'Restore & Apply' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Thinking / Designing Skeleton Indicator -->
        <div v-if="isLoading" class="flex flex-col items-start">
          <div class="flex items-center gap-1.5 mb-1 px-0.5 text-[10px] text-slate-400">
            <Sparkles class="w-3 h-3 text-indigo-500 animate-spin" />
            <span class="font-bold text-slate-600 dark:text-slate-300">Presto Agent</span>
          </div>
          <div class="w-full rounded-2xl rounded-tl-xs border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/30 p-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Loader2 class="w-4 h-4 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
            <div>
              <div class="font-semibold text-slate-800 dark:text-slate-100">
                {{ mode === 'fix' ? 'Analyzing & updating active diagram...' : (mode === 'extend' ? 'Designing feature tables & merging context...' : 'Architecting new database schema...') }}
              </div>
              <div class="text-[10px] text-slate-400">
                {{ mode === 'new' ? 'Generating tables, primary/foreign keys & relationships' : 'Preserving existing schema & preparing incremental changes for approval' }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Prompt Input Composer at Bottom -->
      <div class="p-2.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-900/90 space-y-1.5 shrink-0">
        <div class="relative">
          <textarea
            v-model="userPrompt"
            @keydown.enter.exact.prevent="sendPrompt"
            rows="3"
            :placeholder="composerPlaceholder"
            :disabled="isLoading"
            class="w-full p-2.5 pr-10 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 resize-none leading-relaxed"
          ></textarea>

          <button
            type="button"
            @click="sendPrompt"
            :disabled="isLoading || !userPrompt.trim() || userPrompt.length > (state.userProfile?.maxPromptLength || 3000)"
            class="absolute right-2 bottom-2.5 p-2 rounded-lg bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-sm transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Send prompt to Presto Agent (Enter)"
          >
            <Loader2 v-if="isLoading" class="w-3.5 h-3.5 animate-spin" />
            <Send v-else class="w-3.5 h-3.5" />
          </button>
        </div>

        <div class="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
          <span>Press <kbd class="px-1 py-0.2 bg-slate-200 dark:bg-slate-800 rounded font-mono">Enter</kbd> to send</span>
          <span
            class="font-mono"
            :class="userPrompt.length > (state.userProfile?.maxPromptLength || 3000) ? 'text-rose-500 font-bold' : ''"
          >
            {{ userPrompt.length }} / {{ (state.userProfile?.maxPromptLength || 3000).toLocaleString() }}
          </span>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import {
  state,
  activeProject,
  generateSchemaWithAI,
  applyAiGeneratedSchema,
  isUpgradeCreditsEnabled,
  loginWithGoogle
} from '../stores/schemaStore.js';
import {
  Sparkles,
  Zap,
  Wand2,
  Loader2,
  CheckCircle2,
  Check,
  X,
  Send,
  RotateCcw,
  PlusCircle,
  Layers,
  Wrench,
  ExternalLink
} from 'lucide-vue-next';

// Default to 'extend' whenever the active diagram already has tables so existing schemas are never accidentally replaced
const hasExistingTables = () => (activeProject.value?.tables?.length || 0) > 0;
const mode = ref(hasExistingTables() ? 'extend' : 'new'); // 'extend' | 'fix' | 'new'
const userManuallyChoseMode = ref(false);
const dialect = ref(activeProject.value?.dialect || 'postgres');
const userPrompt = ref('');
const isLoading = ref(false);
const isApplying = ref(false);
const chatContainerRef = ref(null);

function selectMode(newMode) {
  mode.value = newMode;
  userManuallyChoseMode.value = true;
}

function isExistingTableInActiveProject(tableName) {
  if (!tableName || !activeProject.value?.tables) return false;
  const lower = tableName.toLowerCase().trim();
  return activeProject.value.tables.some(t => (t.name || '').toLowerCase().trim() === lower);
}

const formatTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const messages = ref([
  {
    id: 'msg-welcome',
    role: 'agent',
    time: formatTime(),
    isWelcome: true,
    text: "Hi! I'm Presto, your interactive Database Architect Agent.\n\nUse Add / Extend or Fix / Edit to add new feature tables or modify columns while keeping all your existing tables intact—or choose New Project to generate a brand-new schema from scratch."
  }
]);

watch(
  () => activeProject.value?.id,
  () => {
    if (activeProject.value?.dialect) {
      dialect.value = activeProject.value.dialect;
    }
    if (!userManuallyChoseMode.value) {
      mode.value = hasExistingTables() ? 'extend' : 'new';
    } else if (hasExistingTables() && mode.value === 'new') {
      // When switching to an existing populated project, default back to non-destructive 'extend'
      mode.value = 'extend';
    }
  }
);

watch(
  () => activeProject.value?.dialect,
  (newDialect) => {
    if (newDialect) dialect.value = newDialect;
  }
);

const composerPlaceholder = computed(() => {
  if (mode.value === 'fix') {
    return `Ask Presto to modify, normalize, or fix tables in '${activeProject.value?.name || 'current diagram'}' (existing tables are preserved)...`;
  }
  if (mode.value === 'extend') {
    return `Describe feature tables or columns to add to '${activeProject.value?.name || 'current diagram'}' (e.g. "Add reviews and ratings tables linked to users")...`;
  }
  return 'Describe a brand-new database project to create from scratch (e.g. "Parcel delivery system with couriers and live tracking")...';
});

const activeQuickPrompts = computed(() => {
  if (mode.value === 'fix') {
    return [
      {
        label: '🔧 Normalize & fix missing Foreign Keys',
        prompt: 'Inspect the current diagram, add any missing primary or foreign key relationships, ensure 3NF normalization, and standardize column data types.'
      },
      {
        label: '🕒 Add audit & soft-delete timestamps',
        prompt: 'Update all tables in the current schema to include created_at, updated_at, and deleted_at timestamp columns where appropriate.'
      },
      {
        label: '🛡️ Add RBAC roles & permissions tables',
        prompt: 'Extend and refactor the user management tables in this schema to support Role-Based Access Control (roles, permissions, role_permissions, user_roles).'
      }
    ];
  }
  if (mode.value === 'extend') {
    return [
      {
        label: '💳 Add Billing, Invoices & Subscriptions',
        prompt: 'Extend the current schema with subscription_plans, customer_subscriptions, invoices, and payment_transactions linked to existing users.'
      },
      {
        label: '🔔 Add Notifications & Activity Audit Log',
        prompt: 'Extend the schema with user_notifications and audit_logs tables linked to the primary user/account table.'
      },
      {
        label: '⭐ Add Reviews, Ratings & Comments',
        prompt: 'Add customer reviews, star ratings, and threaded comments tables connected to the existing entities.'
      }
    ];
  }
  return [
    {
      label: '🛒 E-Commerce Store & Checkout',
      prompt: 'E-commerce platform with users, categories, products, product variants, carts, orders, order items, payments, and reviews.'
    },
    {
      label: '📦 Parcel Delivery & Courier Fleet',
      prompt: 'Parcel delivery management system with customers, couriers, vehicles, deliveries, tracking events, and proof of delivery.'
    },
    {
      label: '🏥 Hospital & Patient EMR System',
      prompt: 'Hospital management system tracking patients, doctors, departments, appointments, medical records, prescriptions, and billing.'
    },
    {
      label: '🎓 LMS Online Course Platform',
      prompt: 'Online learning platform with instructors, students, courses, modules, lessons, enrollments, quizzes, and certificates.'
    }
  ];
});

function scrollToBottom() {
  nextTick(() => {
    if (chatContainerRef.value) {
      chatContainerRef.value.scrollTop = chatContainerRef.value.scrollHeight;
    }
  });
}

function useSamplePrompt(chip) {
  userPrompt.value = chip.prompt;
}

function resetConversation() {
  messages.value = [
    {
      id: 'msg-welcome-' + Date.now(),
      role: 'agent',
      time: formatTime(),
      isWelcome: true,
      text: "Conversation cleared. Ready when you are! Use Add / Extend or Fix / Edit to modify your current diagram non-destructively, or New Project to start fresh."
    }
  ];
}

async function handleSignIn() {
  if (state.isLoggingIn) return;
  await loginWithGoogle();
}

// Detect if user prompt is asking to add/modify/fix an existing diagram so we don't accidentally wipe their schema in 'new' mode
function detectEffectiveMode(promptText, selectedMode) {
  if (!hasExistingTables()) return 'new';
  if (selectedMode !== 'new') return selectedMode;

  const asksForIncrementalChange = /\b(add|modify|update|edit|fix|extend|alter|append|attach|include|insert|change|refactor|connect|link)\b/i.test(promptText);
  const explicitlyAsksForNewProject = /\b(new project|new schema|new database|brand new|from scratch|start over)\b/i.test(promptText);

  if (asksForIncrementalChange && !explicitlyAsksForNewProject) {
    mode.value = 'extend';
    return 'extend';
  }
  return selectedMode;
}

async function sendPrompt() {
  const promptText = userPrompt.value.trim();
  if (!promptText || isLoading.value) return;

  const maxLen = state.userProfile?.maxPromptLength || 3000;
  if (promptText.length > maxLen) return;

  const currentMode = detectEffectiveMode(promptText, mode.value);
  const currentDialect = dialect.value;

  messages.value.push({
    id: 'msg-user-' + Date.now(),
    role: 'user',
    mode: currentMode,
    time: formatTime(),
    text: promptText
  });

  userPrompt.value = '';
  isLoading.value = true;
  scrollToBottom();

  try {
    const historyForApi = messages.value
      .filter(m => !m.isWelcome && !m.isError)
      .slice(-6)
      .map(m => ({ role: m.role, text: m.text }));

    const schemaResult = await generateSchemaWithAI(
      promptText,
      currentDialect,
      currentMode,
      historyForApi
    );

    const tableCount = schemaResult?.tables?.length || 0;
    const relCount = schemaResult?.relationships?.length || 0;
    const replyText =
      schemaResult?.agentReply ||
      schemaResult?.description ||
      `I've prepared ${currentMode === 'new' ? 'a new schema project' : 'an incremental update'} with ${tableCount} tables and ${relCount} relationships. Review the proposal below and click Approve to merge it into your diagram.`;

    messages.value.push({
      id: 'msg-agent-' + Date.now(),
      role: 'agent',
      mode: currentMode,
      time: formatTime(),
      text: replyText,
      proposal: schemaResult,
      status: 'pending',
      showDetails: false
    });
  } catch (err) {
    messages.value.push({
      id: 'msg-err-' + Date.now(),
      role: 'agent',
      mode: currentMode,
      time: formatTime(),
      isError: true,
      text: err.message || 'Failed to generate schema proposal. Please try again.'
    });
  } finally {
    isLoading.value = false;
    scrollToBottom();
  }
}

async function approveProposal(msg, overrideMode) {
  if (!msg || !msg.proposal || isApplying.value) return;
  isApplying.value = true;
  try {
    const targetMode = overrideMode || msg.mode || mode.value;
    msg.mode = targetMode;
    await applyAiGeneratedSchema(msg.proposal, targetMode);
    msg.status = 'approved';
    // Keep the user in the Presto Agent tab so they can continue iterating if desired
    state.activeTab = 'agent';
  } finally {
    isApplying.value = false;
  }
}

function rejectProposal(msg) {
  if (!msg) return;
  msg.status = 'rejected';
}
</script>
