// Dummy env so importing src modules never trips env.ts's fail-fast exit.
process.env.DISCORD_TOKEN ??= 'test-token'
process.env.DISCORD_APP_ID ??= '100000000000000001'
process.env.DISCORD_GUILD_ID ??= '100000000000000002'
process.env.SUPABASE_URL ??= 'http://localhost:54321'
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test-service-key'
process.env.LOG_LEVEL ??= 'silent'
