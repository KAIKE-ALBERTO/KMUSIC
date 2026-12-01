# KMusic

Aplicativo pessoal de música com interface web e cliente Desktop para Windows. A base publicada inclui o cliente Electron, a interface do player e o módulo Flask das salas privadas.

## KMusic Desktop 1.0.9

- Player expandido com letras, clipes e fila de reprodução.
- Vínculo de clipe por faixa, com ajuste de tempo salvo no dispositivo.
- Salas privadas para duas contas. O convidado acompanha as ações do anfitrião.
- Integração opcional com Discord para mostrar faixa, artista e capa.
- Controles de mídia do Windows e ícone do KMusic na barra de tarefas.

Detalhes das versões e da validação em [CHANGELOG.md](CHANGELOG.md).

## Desenvolvimento no Windows

Use Node.js 22, npm, PowerShell e o .NET Framework do Windows para compilar o auxiliar nativo.

```powershell
cd desktop
npm ci
$env:KMUSIC_DESKTOP_URL = 'http://127.0.0.1:5000/'
npm start
npm run dist
```

O instalador é gerado em `installer/output`. A aplicação usa um backend KMusic compatível na URL configurada. O módulo `listening_rooms.py` é registrado na aplicação Flask existente e reutiliza sua autenticação e conexão SQLite. A configuração completa do servidor de produção e o cliente Expo não fazem parte desta publicação.

Para rodar os testes da interface a partir da raiz:

```shell
node tests/web-smoke.cjs
```

Para ativar o Discord, abra **Presença no Discord** pela bandeja do Windows e informe o Application ID do seu próprio aplicativo. A atividade é opcional. O convite de sala é enviado ao convidado pela opção **Copiar convite**.

## Próximas etapas

- Medir tempo de início de reprodução por fonte autorizada e melhorar o feedback de falhas.
- Sincronizar vínculos de clipes entre dispositivos.
- Continuar a validação dos clientes móveis e a revisão de dependências.

O projeto é de uso pessoal. A disponibilidade de áudio, clipes e letras depende das fontes e das permissões aplicáveis.
