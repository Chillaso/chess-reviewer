import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base relativa: funciona igual en un dominio propio que en /chess-reviewer/
export default defineConfig({ base: './', plugins: [react()] })
