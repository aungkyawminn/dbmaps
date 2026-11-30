<template>
  <div class="flex-1 flex flex-col overflow-hidden bg-white dark:bg-slate-800/95">
    <!-- Agent Header -->
    <div class="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between shrink-0">
      <div class="flex items-center gap-2.5 min-w-0">
        <div class="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-white shadow-xs shrink-0">
          <Sparkles class="w-3.5 h-3.5 text-amber-300" />
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="font-bold text-slate-900 dark:text-white text-xs truncate">Presto AI Consultant</span>
          </div>
          <p class="text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate">
            Database Architecture &amp; Schema Advisor
          </p>
        </div>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <button
          v-if="messages.length > 1"
          @click="resetConversation"
          class="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 rounded-lg transition cursor-pointer"
          title="Reset consultation thread"
        >
          <RotateCcw class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Credit Balance Bar (Signed-in Users) -->
    <div
      v-if="state.currentUser?.isLoggedIn"
      class="px-3.5 py-1.5 bg-slate-50/70 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between text-[11px] shrink-0"
    >
      <div class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
        <Zap class="w-3 h-3 text-amber-500 shrink-0" />
        <span class="font-sans">Credits:</span>
        <strong class="text-indigo-600 dark:text-indigo-400">{{ (state.userProfile?.creditsRemaining || 0).toLocaleString() }}</strong>
        <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">&middot;</span>
        <span class="text-[10px] uppercase text-slate-500 dark:text-slate-400">
          {{ state.userProfile?.tier || 'free' }}
        </span>
      </div>
      <button
        v-if="isUpgradeCreditsEnabled"
        @click="state.modals.billing = true"
        class="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 cursor-pointer whitespace-nowrap shrink-0"
      >
        <span>Top Up</span>
        <ExternalLink class="w-2.5 h-2.5" />
      </button>
    </div>

    <!-- Guest Sign-In Gate -->
    <div v-if="!state.currentUser?.isLoggedIn" class="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center space-y-4">
      <div class="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center shadow-md text-white">
        <Sparkles class="w-6 h-6 text-amber-300" />
      </div>
      <div class="space-y-1.5">
        <h4 class="text-sm font-bold text-slate-900 dark:text-white">
          Unlock Presto AI Consultant
        </h4>
        <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Collaborate with an context-aware AI Database Consultant that automatically inspects your saved schema to advise on architecture, design new tables, or optimize relationships.
        </p>
      </div>

      <div class="w-full space-y-2 text-left text-[11px]">
        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center gap-2.5">
          <Sparkles class="w-4 h-4 text-indigo-500 shrink-0" />
          <div>
            <div class="font-bold text-slate-800 dark:text-slate-200">Automatic Context Detection</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400">Detects empty vs. populated schemas automatically</div>
          </div>
        </div>
        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700/70 flex items-center gap-2.5">
          <Wrench class="w-4 h-4 text-emerald-500 shrink-0" />
          <div>
            <div class="font-bold text-slate-800 dark:text-slate-200">Architecture Review &amp; Non-Destructive Merge</div>
            <div class="text-[10px] text-slate-500 dark:text-slate-400">Consult on 3NF, indexing, and approve changes safely</div>
          </div>
        </div>
      </div>

      <button
        @click="handleSignIn"
        :disabled="state.isLoggingIn"
        class="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60 whitespace-nowrap"
      >
        <Loader2 v-if="state.isLoggingIn" class="w-4 h-4 animate-spin" />
        <Sparkles v-else class="w-4 h-4 text-amber-300" />
        <span>{{ state.isLoggingIn ? 'Connecting...' : 'Sign in with Google (50k Free Credits)' }}</span>
      </button>
    </div>

    <!-- Authenticated Interactive Consultant Workspace -->
    <template v-else>
      <!-- Automatic Schema Context & Dialect Bar (No manual mode toggles needed) -->
      <div class="px-3 py-2 bg-slate-50/90 dark:bg-slate-900/50 border-b border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2 shrink-0">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
            <template v-if="savedTableCount > 0">
              <span class="font-semibold text-slate-700 dark:text-slate-200 truncate" :title="activeProject?.name">
                {{ activeProject?.name || 'Current Schema' }}
              </span>
              <span aria-hidden="true">&middot;</span>
              <span class="font-mono tabular-nums text-indigo-600 dark:text-indigo-400 shrink-0">
                {{ savedTableCount }} {{ savedTableCount === 1 ? 'table' : 'tables' }}
              </span>
              <span aria-hidden="true">&middot;</span>
              <span class="text-emerald-600 dark:text-emerald-400 shrink-0">Active Context</span>
            </template>
            <template v-else>
              <span class="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {{ activeProject?.name || 'Empty Schema' }}
              </span>
              <span aria-hidden="true">&middot;</span>
              <span class="text-indigo-600 dark:text-indigo-400 shrink-0">New Schema Design</span>
            </template>
          </div>
        </div>

        <select
          v-model="dialect"
          aria-label="Target SQL Dialect"
          class="px-2 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md text-[10px] font-mono text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-500 shrink-0 cursor-pointer"
        >
          <option value="postgres">PostgreSQL</option>
          <option value="mysql">MySQL</option>
          <option value="sqlite">SQLite</option>
          <option value="mssql">SQL Server</option>
          <option value="snowflake">Snowflake</option>
        </select>
      </div>

      <!-- Conversation Thread & Consultant Cards -->
      <div ref="chatContainerRef" class="flex-1 overflow-y-auto p-3 space-y-3">
        <div
          v-for="msg in messages"
          :key="msg.id"
          class="flex flex-col"
          :class="msg.role === 'user' ? 'items-end' : 'items-start'"
        >
          <!-- Role & Intent Metadata Line -->
          <div class="flex items-center gap-1.5 mb-1 px-0.5 text-[10px] text-slate-400">
            <template v-if="msg.role === 'agent'">
              <span class="font-bold text-slate-700 dark:text-slate-300">Presto Consultant</span>
              <template v-if="msg.intentLabel">
                <span aria-hidden="true">&middot;</span>
                <span class="text-indigo-600 dark:text-indigo-400 font-medium">{{ msg.intentLabel }}</span>
              </template>
            </template>
            <template v-else>
              <span class="font-semibold text-slate-500 dark:text-slate-400">You</span>
            </template>
            <span aria-hidden="true">&middot;</span>
            <span class="font-mono tabular-nums">{{ msg.time }}</span>
          </div>

          <!-- User Prompt Bubble -->
          <div
            v-if="msg.role === 'user'"
            class="max-w-[90%] px-3 py-2 rounded-2xl rounded-tr-xs bg-indigo-600 text-white text-xs leading-relaxed shadow-xs break-words"
          >
            {{ msg.text }}
          </div>

          <!-- Consultant Response Bubble -->
          <div
            v-else
            class="w-full rounded-2xl rounded-tl-xs border p-3 space-y-2.5 text-xs leading-relaxed shadow-xs"
            :class="msg.isError
              ? 'bg-red-50/90 dark:bg-red-950/40 border-red-200 dark:border-red-800/80 text-red-700 dark:text-red-300'
              : 'bg-slate-50 dark:bg-slate-900/90 border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200'"
          >
            <!-- Dynamic Welcome Message Based on Live Schema State -->
            <template v-if="msg.isWelcome">
              <p class="whitespace-pre-line">{{ welcomeIntroText }}</p>

              <!-- Context-Aware Starter Prompts -->
              <div class="pt-1.5 space-y-1.5">
                <div class="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  {{ savedTableCount > 0 ? 'Suggested consultations for this schema:' : 'Start a new architecture consultation:' }}
                </div>
                <div class="flex flex-col gap-1.5">
                  <button
                    v-for="(chip, cIdx) in activeQuickPrompts"
                    :key="cIdx"
                    type="button"
                    @click="submitSuggestedPrompt(chip.prompt)"
                    :disabled="isLoading"
                    class="px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200/80 dark:border-slate-700 rounded-xl text-[11px] text-left text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Wand2 class="w-3 h-3 text-indigo-500 shrink-0" />
                    <span class="truncate">{{ chip.label }}</span>
                  </button>
                </div>
              </div>
            </template>

            <template v-else>
              <!-- Main Conversational Consultant Reply -->
              <p class="whitespace-pre-line">{{ msg.text }}</p>

              <!-- Consultant Architectural Insights & Recommendations -->
              <div
                v-if="msg.proposal?.consultantNotes?.length"
                class="p-2.5 rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/70 space-y-1.5"
              >
                <div class="text-[10px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between">
                  <span>Architectural Insights &amp; Recommendations</span>
                </div>
                <ul class="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <li
                    v-for="(note, nIdx) in msg.proposal.consultantNotes"
                    :key="nIdx"
                    class="flex items-start gap-1.5 leading-snug"
                  >
                    <span aria-hidden="true" class="text-indigo-500 font-bold select-none">&bull;</span>
                    <span>{{ note }}</span>
                  </li>
                </ul>
              </div>

              <!-- Interactive Schema Proposal & Approval Stage Card (Shown when concrete schema changes exist) -->
              <div
                v-if="hasProposedSchemaChanges(msg.proposal)"
                class="mt-2 rounded-xl border overflow-hidden transition-all"
                :class="[
                  msg.status === 'approved'
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                    : msg.status === 'rejected'
                      ? 'bg-slate-100/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 opacity-65'
                      : 'bg-white dark:bg-slate-800 border-indigo-300 dark:border-indigo-700 shadow-xs'
                ]"
              >
                <!-- Proposal Header -->
                <div class="px-3 py-2 bg-slate-100/80 dark:bg-slate-900/60 border-b border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-2">
                  <span class="font-bold text-slate-800 dark:text-slate-100 text-[11px] truncate">
                    {{ msg.proposal.schemaName || 'Proposed Schema Changes' }}
                  </span>
                  <span
                    class="text-[10px] font-mono shrink-0"
                    :class="[
                      msg.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                        : msg.status === 'rejected'
                          ? 'text-slate-500'
                          : 'text-amber-700 dark:text-amber-300 font-semibold'
                    ]"
                  >
                    {{ msg.status === 'approved' ? 'Applied' : (msg.status === 'rejected' ? 'Discarded' : 'Ready to Apply') }}
                  </span>
                </div>

                <!-- Proposal Metrics & Diff Summary -->
                <div class="p-2.5 space-y-2 text-[11px]">
                  <div class="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span>{{ getProposalActionDescription(msg) }}</span>
                    <span>{{ msg.proposal.tables?.length || 0 }} Tables &middot; {{ msg.proposal.relationships?.length || 0 }} Refs</span>
                  </div>

                  <!-- Non-Destructive Preservation Notice when updating an existing populated schema -->
                  <div
                    v-if="msg.targetAction !== 'new_project' && savedTableCount > 0"
                    class="px-2.5 py-1.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-1.5 text-[10px] text-emerald-700 dark:text-emerald-300"
                  >
                    <CheckCircle2 class="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>
                      Non-destructive update: all {{ savedTableCount }} existing tables in <strong>{{ activeProject?.name }}</strong> remain intact.
                    </span>
                  </div>

                  <!-- Bullet Changes Summary from Consultant -->
                  <ul v-if="msg.proposal.changesSummary?.length" class="space-y-1 pl-0.5">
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
                  <div v-if="msg.proposal.tables?.length" class="space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                    <div class="flex items-center justify-between">
                      <span class="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Proposed Tables</span>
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
                            <template v-if="savedTableCount > 0 && msg.targetAction !== 'new_project'">
                              <span aria-hidden="true" class="text-slate-300 dark:text-slate-600">&middot;</span>
                              <span
                                class="text-[9px] font-mono font-semibold shrink-0"
                                :class="isExistingTableInActiveProject(tbl.name)
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'"
                              >
                                {{ isExistingTableInActiveProject(tbl.name) ? 'modified' : 'new' }}
                              </span>
                            </template>
                          </div>
                          <span class="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">{{ tbl.columns?.length || 0 }} cols</span>
                        </div>

                        <!-- Expanded Column List -->
                        <div v-if="msg.showDetails && tbl.columns?.length" class="mt-1.5 pl-2.5 border-l border-slate-200 dark:border-slate-700 space-y-0.5">
                          <div
                            v-for="col in tbl.columns"
                            :key="col.name"
                            class="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400"
                          >
                            <div class="flex items-center gap-1 truncate">
                              <span v-if="col.pk || col.isPk" class="text-[9px] text-amber-600 dark:text-amber-400 font-bold">PK</span>
                              <span v-if="col.fk || col.isFk" class="text-[9px] text-blue-600 dark:text-blue-400 font-bold">FK</span>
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
                        @click="approveProposal(msg, msg.targetAction)"
                        :disabled="isApplying"
                        class="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold rounded-lg text-[11px] transition flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Check class="w-3.5 h-3.5 stroke-[2.5]" />
                        <span class="truncate">{{ getPrimaryApproveLabel(msg) }}</span>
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

                    <!-- Secondary option when tables already exist so user always has full control -->
                    <div v-if="savedTableCount > 0" class="flex items-center justify-center">
                      <button
                        v-if="msg.targetAction === 'new_project'"
                        type="button"
                        @click="approveProposal(msg, 'auto')"
                        :disabled="isApplying"
                        class="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Or merge into current '{{ activeProject?.name }}' diagram instead
                      </button>
                      <button
                        v-else
                        type="button"
                        @click="approveProposal(msg, 'new_project')"
                        :disabled="isApplying"
                        class="text-[10px] font-medium text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Or apply as a separate new project instead
                      </button>
                    </div>
                  </div>

                  <!-- Re-apply & Version Checkpoint confirmation if already approved or rejected -->
                  <div v-else class="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                    <div class="truncate">
                      <template v-if="msg.status === 'approved'">
                        <span class="text-emerald-700 dark:text-emerald-400 font-semibold">Applied</span>
                        <template v-if="msg.savedVersionName">
                          <span aria-hidden="true"> &middot; </span>
                          <span class="font-mono" :title="msg.savedVersionName">Saved {{ msg.savedVersionName.split('—')[0].trim() }}</span>
                        </template>
                      </template>
                      <template v-else>
                        <span>Proposal discarded.</span>
                      </template>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <button
                        v-if="msg.status === 'approved'"
                        type="button"
                        @click="state.activeTab = 'history'"
                        class="text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline font-medium cursor-pointer"
                      >
                        History
                      </button>
                      <span v-if="msg.status === 'approved'" aria-hidden="true" class="text-slate-300 dark:text-slate-600">&middot;</span>
                      <button
                        type="button"
                        @click="approveProposal(msg, msg.targetAction)"
                        class="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                      >
                        {{ msg.status === 'approved' ? 'Apply Again' : 'Restore & Apply' }}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Clickable Follow-Up Consultant Suggestions -->
              <div
                v-if="msg.proposal?.followUpSuggestions?.length"
                class="pt-1.5 space-y-1"
              >
                <div class="text-[10px] font-semibold text-slate-400">Suggested next steps:</div>
                <div class="flex flex-col gap-1">
                  <button
                    v-for="(followUp, fIdx) in msg.proposal.followUpSuggestions.slice(0, 3)"
                    :key="fIdx"
                    type="button"
                    @click="submitSuggestedPrompt(followUp)"
                    :disabled="isLoading"
                    class="px-2.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200/80 dark:border-slate-700 rounded-lg text-[11px] text-left text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Wand2 class="w-3 h-3 text-indigo-500 shrink-0" />
                    <span class="truncate">{{ followUp }}</span>
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>

        <!-- Consultant Thinking Skeleton Indicator -->
        <div v-if="isLoading" class="flex flex-col items-start">
          <div class="flex items-center gap-1.5 mb-1 px-0.5 text-[10px] text-slate-400">
            <span class="font-bold text-slate-600 dark:text-slate-300">Presto Consultant</span>
          </div>
          <div class="w-full rounded-2xl rounded-tl-xs border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/30 p-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Loader2 class="w-4 h-4 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
            <div>
              <div class="font-semibold text-slate-800 dark:text-slate-100">
                {{ savedTableCount > 0 ? `Reviewing '${activeProject?.name || 'current schema'}' (${savedTableCount} tables)...` : 'Architecting database schema...' }}
              </div>
              <div class="text-[10px] text-slate-400">
                {{ savedTableCount > 0 ? 'Evaluating relationships, normalization & non-destructive updates' : 'Designing normalized tables, keys & architectural insights' }}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Prompt Input Composer at Bottom -->
      <div class="p-2.5 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-900/90 space-y-1.5 shrink-0">
        <!-- Live Rate-Limit Cooldown Banner -->
        <div
          v-if="(state.rateLimitCooldowns?.ai?.seconds || 0) > 0"
          class="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-800 dark:text-amber-300"
        >
          <div class="flex items-center gap-1.5 min-w-0">
            <Clock class="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span class="truncate font-medium">Cooldown active — ready to consult again soon</span>
          </div>
          <span class="font-mono font-bold tabular-nums px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-200 shrink-0">
            {{ state.rateLimitCooldowns.ai.seconds }}s
          </span>
        </div>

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
            :disabled="isLoading || (state.rateLimitCooldowns?.ai?.seconds || 0) > 0 || !userPrompt.trim() || userPrompt.length > (state.userProfile?.maxPromptLength || 3000)"
            class="absolute right-2 bottom-2.5 p-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            :title="(state.rateLimitCooldowns?.ai?.seconds || 0) > 0 ? `Cooldown: wait ${state.rateLimitCooldowns.ai.seconds}s` : 'Send message to Presto Consultant (Enter)'"
          >
            <Loader2 v-if="isLoading" class="w-3.5 h-3.5 animate-spin" />
            <Send v-else class="w-3.5 h-3.5" />
          </button>
        </div>

        <div class="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
          <span>Press <kbd class="px-1 py-0.2 bg-slate-200 dark:bg-slate-800 rounded font-mono">Enter</kbd> to consult</span>
          <span
            class="font-mono tabular-nums"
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
  Wrench,
  ExternalLink,
  Clock
} from 'lucide-vue-next';

const savedTableCount = computed(() => activeProject.value?.tables?.length || 0);
const savedRelCount = computed(() => activeProject.value?.relationships?.length || 0);
const dialect = ref(activeProject.value?.dialect || 'postgres');
const userPrompt = ref('');
const isLoading = ref(false);
const isApplying = ref(false);
const chatContainerRef = ref(null);

function isExistingTableInActiveProject(tableName) {
  if (!tableName || !activeProject.value?.tables) return false;
  const lower = tableName.toLowerCase().trim();
  return activeProject.value.tables.some(t => (t.name || '').toLowerCase().trim() === lower);
}

function hasProposedSchemaChanges(proposal) {
  if (!proposal) return false;
  if (proposal.hasSchemaChanges === false && (!proposal.tables || proposal.tables.length === 0)) {
    return false;
  }
  return (Array.isArray(proposal.tables) && proposal.tables.length > 0) ||
    (Array.isArray(proposal.deletedTables) && proposal.deletedTables.length > 0);
}

function formatIntentLabel(intent, hadTables) {
  if (intent === 'advise') return 'Architecture Consultation';
  if (intent === 'optimize') return 'Optimization & Fix';
  if (intent === 'extend') return 'Schema Extension';
  if (intent === 'create') return 'New Architecture';
  return hadTables ? 'Schema Consultation' : 'New Architecture';
}

function getProposalActionDescription(msg) {
  const intent = msg.proposal?.detectedIntent;
  if (msg.targetAction === 'new_project') return 'New Separate Project';
  if (savedTableCount.value === 0) return 'Initial Schema Architecture';
  if (intent === 'optimize') return 'Non-Destructive Optimization';
  return 'Incremental Schema Merge';
}

function getPrimaryApproveLabel(msg) {
  if (msg.targetAction === 'new_project') {
    return 'Approve & Create Separate Project';
  }
  if (savedTableCount.value === 0) {
    return `Approve & Build Schema`;
  }
  return `Approve & Apply to '${activeProject.value?.name || 'Diagram'}'`;
}

const formatTime = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const welcomeIntroText = computed(() => {
  if (savedTableCount.value > 0) {
    const projName = activeProject.value?.name || 'your current diagram';
    return `Hi! I'm Presto, your AI Database Architecture Consultant.\n\nI've automatically loaded "${projName}" (${savedTableCount.value} ${savedTableCount.value === 1 ? 'table' : 'tables'}, ${savedRelCount.value} ${savedRelCount.value === 1 ? 'relationship' : 'relationships'}). Ask me to review your schema, add new feature tables, normalize or fix relationships, or advise on indexing and scaling.`;
  }
  return `Hi! I'm Presto, your AI Database Architecture Consultant.\n\nYour current workspace has no tables yet. Describe your application domain or data requirements and I'll architect a normalized relational schema for you—or ask any database design question to get started.`;
});

const messages = ref([
  {
    id: 'msg-welcome',
    role: 'agent',
    time: formatTime(),
    isWelcome: true,
    text: ''
  }
]);

watch(
  () => activeProject.value?.dialect,
  (newDialect) => {
    if (newDialect) dialect.value = newDialect;
  }
);

const composerPlaceholder = computed(() => {
  if (savedTableCount.value > 0) {
    return `Consult Presto on '${activeProject.value?.name || 'current schema'}' (e.g. "Audit my schema", "Add subscription billing tables", or "Fix missing foreign keys")...`;
  }
  return 'Describe your application domain or ask a database architecture question (e.g. "Multi-tenant SaaS with subscriptions and RBAC")...';
});

const activeQuickPrompts = computed(() => {
  if (savedTableCount.value > 0) {
    return [
      {
        label: 'Audit & review current schema architecture',
        prompt: 'Review my current database schema as a senior database consultant. Point out any normalization, indexing, or relationship improvements and propose fixes if needed.'
      },
      {
        label: 'Normalize & fix missing foreign keys',
        prompt: 'Inspect the current diagram, add any missing primary or foreign key relationships, ensure 3NF normalization, and standardize column data types.'
      },
      {
        label: 'Add billing, invoices & subscriptions',
        prompt: 'Extend the current schema with subscription_plans, customer_subscriptions, invoices, and payment_transactions connected to the existing user/account tables.'
      },
      {
        label: 'Add audit timestamps & activity logs',
        prompt: 'Add created_at and updated_at audit timestamps across tables where missing, and add an audit_logs table linked to the primary user entity.'
      }
    ];
  }
  return [
    {
      label: 'E-Commerce Store, Inventory & Checkout',
      prompt: 'Design a normalized e-commerce platform with users, categories, products, variants, inventory, carts, orders, order_items, payments, and reviews.'
    },
    {
      label: 'Parcel Delivery & Courier Fleet Tracking',
      prompt: 'Architect a parcel delivery management system with customers, couriers, vehicles, shipments, tracking_events, and proof_of_delivery.'
    },
    {
      label: 'Hospital EMR, Appointments & Billing',
      prompt: 'Design a hospital management system tracking patients, doctors, departments, appointments, medical_records, prescriptions, and invoices.'
    },
    {
      label: 'Multi-Tenant B2B SaaS with RBAC',
      prompt: 'Architect a multi-tenant B2B SaaS schema with organizations, users, roles, permissions, organization_members, subscriptions, and api_keys.'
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

function submitSuggestedPrompt(promptStr) {
  if (!promptStr || isLoading.value) return;
  userPrompt.value = promptStr;
  sendPrompt();
}

function resetConversation() {
  messages.value = [
    {
      id: 'msg-welcome-' + Date.now(),
      role: 'agent',
      time: formatTime(),
      isWelcome: true,
      text: ''
    }
  ];
}

async function handleSignIn() {
  if (state.isLoggingIn) return;
  await loginWithGoogle();
}

// Automatically determine whether the user is working on an empty schema, evolving an existing schema,
// or explicitly asking to spin up a separate project while on a populated schema.
function detectTargetAction(promptText) {
  if (savedTableCount.value === 0) {
    return 'auto';
  }
  const explicitlyAsksForSeparateNewProject =
    /\b(new project|separate project|separate schema|new database from scratch|start a new project|create a separate)\b/i.test(promptText);
  return explicitlyAsksForSeparateNewProject ? 'new_project' : 'auto';
}

async function sendPrompt() {
  const promptText = userPrompt.value.trim();
  if (!promptText || isLoading.value || (state.rateLimitCooldowns?.ai?.seconds || 0) > 0) return;

  const maxLen = state.userProfile?.maxPromptLength || 3000;
  if (promptText.length > maxLen) return;

  const hadTablesBeforeRequest = savedTableCount.value > 0;
  const requestedAction = detectTargetAction(promptText);
  const currentDialect = dialect.value;

  messages.value.push({
    id: 'msg-user-' + Date.now(),
    role: 'user',
    time: formatTime(),
    text: promptText
  });

  userPrompt.value = '';
  isLoading.value = true;
  scrollToBottom();

  try {
    const historyForApi = messages.value
      .filter(m => !m.isWelcome && !m.isError && m.text)
      .slice(-6)
      .map(m => ({ role: m.role, text: m.text }));

    const schemaResult = await generateSchemaWithAI(
      promptText,
      currentDialect,
      requestedAction,
      historyForApi
    );

    const detectedIntent = schemaResult?.detectedIntent || (hadTablesBeforeRequest ? 'extend' : 'create');
    const resolvedTargetAction =
      requestedAction === 'new_project' || (hadTablesBeforeRequest && detectedIntent === 'create')
        ? 'new_project'
        : 'auto';

    const tableCount = schemaResult?.tables?.length || 0;
    const relCount = schemaResult?.relationships?.length || 0;
    const replyText =
      schemaResult?.agentReply ||
      schemaResult?.description ||
      (tableCount > 0
        ? `I've prepared a proposal with ${tableCount} tables and ${relCount} relationships. Review the details below and click Approve to apply it to your diagram.`
        : `Here is my architectural analysis for your schema.`);

    messages.value.push({
      id: 'msg-agent-' + Date.now(),
      role: 'agent',
      intentLabel: formatIntentLabel(detectedIntent, hadTablesBeforeRequest),
      targetAction: resolvedTargetAction,
      time: formatTime(),
      text: replyText,
      proposal: schemaResult,
      status: 'pending',
      showDetails: false
    });
  } catch (err) {
    // Preserve typed prompt if temporarily rate-limited so user can resend immediately after cooldown
    if ((state.rateLimitCooldowns?.ai?.seconds || 0) > 0 && !userPrompt.value) {
      userPrompt.value = promptText;
    }
    messages.value.push({
      id: 'msg-err-' + Date.now(),
      role: 'agent',
      time: formatTime(),
      isError: true,
      text: err.message || 'Failed to consult Presto AI. Please try again.'
    });
  } finally {
    isLoading.value = false;
    scrollToBottom();
  }
}

async function approveProposal(msg, overrideTargetAction) {
  if (!msg || !msg.proposal || isApplying.value) return;
  isApplying.value = true;
  try {
    const actionToUse = overrideTargetAction || msg.targetAction || 'auto';
    msg.targetAction = actionToUse;
    const res = await applyAiGeneratedSchema(msg.proposal, actionToUse);
    msg.savedVersionName = res?.savedVersion?.versionName || null;
    msg.status = 'approved';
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
