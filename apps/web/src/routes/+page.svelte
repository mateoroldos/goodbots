<script lang="ts">
  import WaitingOnYou from "#lib/approvals/WaitingOnYou.svelte";
  import StartThreadForm from "#lib/threads/StartThreadForm.svelte";
</script>

<div class="grid max-w-2xl gap-10 p-8">
  <WaitingOnYou />

  <div class="grid max-w-md gap-6">
    <hgroup class="grid gap-1">
      <h1 class="text-2xl font-semibold tracking-tight">Start a thread</h1>
      <p class="text-muted-foreground">
        Talk to an agent about one thing. It keeps the conversation.
      </p>
    </hgroup>

    <StartThreadForm />
  </div>
</div>
