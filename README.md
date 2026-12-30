<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:061E5C,50:0F172A,100:2563EB&height=280&section=header&text=FinThropic&fontSize=70&fontColor=ffffff&animation=fadeIn&fontAlignY=38&desc=AI-Powered%20Knowledge%20Assistant&descAlignY=58&descSize=18" width="100%" />

<img src="web/src/app/icon.svg" width="84" alt="FinThropic Logo" />

**Ask in English or Vietnamese.**

Answers grounded in club documents, with traceable citations.

[![Explore FinThropic](https://img.shields.io/badge/EXPLORE_FINTHROPIC-FF9838?style=for-the-badge&logo=vercel&logoColor=061E5C)](https://finthropic.vercel.app)

</div>
<img src="web/src/app/icon.svg" width="84" alt="FinThropic Logo" />

# FinThropic

**AI-powered knowledge assistant for RMIT Vietnam FinTech Club.**

Ask in English or Vietnamese. Get answers grounded in club documents, with traceable citations.

[![Explore FinThropic](https://img.shields.io/badge/EXPLORE_FINTHROPIC-FF9838?style=for-the-badge&logo=vercel&logoColor=061E5C)](https://finthropic.vercel.app)
[![Contributing](https://img.shields.io/badge/Contributing-061E5C?style=for-the-badge&logo=github)](CONTRIBUTING.md)
[![Security](https://img.shields.io/badge/Security-061E5C?style=for-the-badge&logo=github)](SECURITY.md)

[![CI](https://github.com/rmitvietnamfintechclub/FinThropic/actions/workflows/ci.yml/badge.svg)](https://github.com/rmitvietnamfintechclub/FinThropic/actions)
![Next.js](https://img.shields.io/badge/Next.js-061E5C?style=flat-square&logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-061E5C?style=flat-square&logo=typescript)
![Bun](https://img.shields.io/badge/Bun_1.3-061E5C?style=flat-square&logo=bun)
![Supabase](https://img.shields.io/badge/Supabase-061E5C?style=flat-square&logo=supabase)
![Python](https://img.shields.io/badge/Python_3.12-061E5C?style=flat-square&logo=python)
![Vercel](https://img.shields.io/badge/Vercel-061E5C?style=flat-square&logo=vercel)

</div>

---

## Table of Contents

- [About](#about)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Usage](#usage)
- [Project Structure](#project-structure)
- [Development](#development)
- [Contributing](#contributing)
- [Roadmap](#roadmap)
- [Security](#security)
- [Credits](#credits)
- [License](#license)
- [Contact](#contact)

## About

Club knowledge is scattered across documents, making it difficult for members to find reliable information without manually searching through files or repeatedly asking other members.

FinThropic centralises that knowledge into an AI-powered assistant that retrieves relevant information from club documents and generates answers with traceable citations.

The project is developed by RMIT Vietnam FinTech Club.

## Features

- **Document-grounded answers:** Generate responses based on club documents rather than relying solely on general AI knowledge.
- **Source citations:** Trace answers back to their supporting documents.
- **Bilingual support:** Ask questions in English or Vietnamese.
- **Document ingestion:** Process and chunk documents for retrieval.
- **Authentication and access control:** Manage access through Supabase.
- **Administrative tools:** Support document and system management.
- **Automated quality checks:** Enforce code quality, architecture, testing and security rules through CI.

## Tech Stack

| Category | Technology |
| --- | --- |
| Frontend | Next.js, TypeScript |
| Backend | Next.js Server |
| Authentication | Supabase Auth |
| Database | Supabase |
| Document ingestion | Python 3.12 |
| Package management | Bun 1.3, pip |
| Testing | Vitest, Pytest |
| Code quality | ESLint, Prettier, Ruff, Mypy |
| Deployment | Vercel |
| CI/CD | GitHub Actions |

## Architecture

FinThropic consists of a Next.js application, a Supabase backend and a Python document ingestion worker.

```mermaid
flowchart LR
    U["Members (EN/VI) & Admins"] <--> W["Next.js App (Vercel)"]
    W <--> S["Supabase (Auth, DB & Search)"]
    W --> P["Python Worker (ingest/)"]
    P --> S
```

| Component | Responsibility |
| --- | --- |
| Next.js App | User interface, application logic and server endpoints |
| Supabase | Authentication, database and document retrieval |
| Python Worker | Document processing and chunking |

Read the full [Architecture Documentation](docs/ARCHITECTURE.md).

## Prerequisites

Install the following before setting up the project:

| Dependency | Required version |
| --- | --- |
| Git | Latest stable |
| Node.js | 22 |
| Bun | 1.3 |
| Python | 3.12 |

Additional requirements:

- Access to the project's Supabase environment.
- Test environment values from the Project Leader.
- Vercel access if working on deployment.

> [!WARNING]
> Never commit `.env.local`, API keys or other secrets to Git.

### Windows users

Install Bun through [bun.sh](https://bun.sh), not through npm.

If PowerShell blocks virtual environment activation:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

For older clones predating `.gitattributes`, line-ending repair may require:

```bash
git rm -rq --cached . && git reset --hard
```

This command discards uncommitted changes. Back up your work before running it.

## Installation

### 1. Clone the repository

```bash
git clone https://github.com/rmitvietnamfintechclub/FinThropic.git
cd FinThropic
```

### 2. Configure the web application

```bash
cd web
cp .env.example .env.local
bun install
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
bun install
```

Fill in `.env.local` using the test environment values provided by the Project Leader.

The application validates environment variables at startup. Until the Supabase environment is provisioned (`PBI-002`), a valid URL and non-empty strings are sufficient for the home page and health endpoint.

### 3. Start the development server

```bash
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 4. Set up the Python worker

From the repository root:

```bash
cd ingest
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
pytest -q
```

On Windows PowerShell:

```powershell
cd ingest
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
pytest -q
```

## Usage

### Ask questions

Open the [live application](https://finthropic.vercel.app) and submit a question in English or Vietnamese.

Example questions:

```text
How can I join the FinTech Club?
```

```text
What events does the club organise?
```

```text
Quy trình đăng ký thành viên mới như thế nào?
```

FinThropic retrieves relevant information from available documents and provides an answer with supporting citations.

The quality of an answer depends on the availability and relevance of the underlying documents.

### Health check

Check whether the application is running locally:

```bash
curl http://localhost:3000/api/health
```

### Run tests

Frontend:

```bash
cd web
bun run test
```

Python worker:

```bash
cd ingest
pytest -q
```

## Project Structure

```text
FinThropic/
├── .github/                  # CI/CD and repository automation
├── assets/                   # README visuals
├── docs/                     # Technical documentation and ADRs
├── fixtures/                 # Synthetic test documents
├── ingest/                   # Python document ingestion worker
├── supabase/                 # Database and Supabase configuration
├── web/
│   └── src/
│       ├── app/              # Next.js routes and pages
│       ├── common/ui/        # Shared UI components
│       ├── components/       # Feature components
│       ├── contracts/        # Shared data contracts
│       └── server/
│           ├── ai/           # AI-related utilities
│           ├── eval/         # Evaluation logic
│           ├── middlewares/  # Server middleware
│           └── modules/      # Backend feature modules
├── CONTRIBUTING.md
├── SECURITY.md
└── README.md
```

| Area | Documentation |
| --- | --- |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| API endpoints | [docs/ENDPOINTS.md](docs/ENDPOINTS.md) |
| Data models | [docs/MODELS.md](docs/MODELS.md) |
| Coding standards | [docs/CODING_STANDARD.md](docs/CODING_STANDARD.md) |
| Architecture decisions | [docs/adr/](docs/adr/) |
| Operations | [docs/OPERATIONS.md](docs/OPERATIONS.md) |

Reference implementations:

- `web/src/components/health/HealthBadge/`
- `web/src/server/modules/health/`
- `web/src/contracts/health.dto.ts`

## Development

### Available commands

Run web commands inside `web/`.

| Command | Description |
| --- | --- |
| `bun run dev` | Start development server |
| `bun run format` | Format source code |
| `bun run format:check` | Check formatting |
| `bun run lint` | Run ESLint |
| `bun run typecheck` | Check TypeScript types |
| `bun run arch` | Check architecture rules |
| `bun run test` | Run Vitest |
| `bun run build` | Build for production |
| `bun run check:bundle` | Check production bundle for secrets |

Run Python commands inside `ingest/` with the virtual environment activated.

| Command | Description |
| --- | --- |
| `ruff check .` | Lint Python code |
| `ruff format --check .` | Check Python formatting |
| `mypy` | Check Python types |
| `pytest -q` | Run Python tests |

### Continuous integration

CI checks include:

- Code formatting and linting.
- Type checking.
- Architecture rules.
- Automated tests.
- Production builds and bundle checks.
- PR title validation.
- Secret scanning.
- CodeQL security analysis.

Check the [GitHub Actions](https://github.com/rmitvietnamfintechclub/FinThropic/actions) page for the latest results.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before making changes.

### Reporting bugs

Open a GitHub issue with:

- A clear description of the problem.
- Steps to reproduce it.
- Expected and actual behaviour.
- Relevant screenshots or error logs, without exposing secrets or private data.

[Open an issue](https://github.com/rmitvietnamfintechclub/FinThropic/issues/new)

### Submitting a pull request

1. Pull the latest changes from `main`.
2. Create a branch following the naming convention:

   ```bash
   git checkout -b feat/<issue-number>-short-name
   ```

3. Implement a focused change.
4. Run the relevant checks locally.
5. Open a pull request using the repository template.
6. Pass CI and obtain at least one approval.
7. Squash merge after approval.

Keep pull requests small enough to complete within one or two days.

Do not bypass linting or architecture rules. If an existing rule no longer fits, propose an Architecture Decision Record (ADR).

### Sprint workflow

- Merge deadline: Saturday, 23:59 (GMT+7).
- Sprint tags: `sprint-N`, created on Sunday.
- Local testing: `bun run dev`.
- Deployment: Merges to `main` automatically deploy to Vercel after migrations.

See [docs/OPERATIONS.md](docs/OPERATIONS.md) and ADR 0039 for deployment details.

## Roadmap

The roadmap is organised around improving the reliability, coverage and usability of FinThropic.

| Area | Direction |
| --- | --- |
| Document ingestion | Expand and maintain the knowledge base |
| Retrieval | Improve relevant document retrieval |
| Answer quality | Strengthen answer accuracy and citation reliability |
| Evaluation | Improve automated testing and evaluation |
| User experience | Refine the member and administrator experience |
| Security | Maintain access control and data protection |

Track planned work through [GitHub Issues](https://github.com/rmitvietnamfintechclub/FinThropic/issues).

## Security

- Never commit secrets or environment files.
- Keep sensitive keys in `.env.local` or Vercel.
- Rotate leaked keys immediately.
- Use the Supabase secret key only in authorised server-side contexts.
- Never expose privileged keys to browser code.
- Do not commit real club documents to Git.
- Use synthetic documents in `fixtures/`.
- Keep private documents in `fixtures/private/`.

To report a vulnerability, follow [SECURITY.md](SECURITY.md). Do not disclose vulnerabilities through public GitHub issues.

## Credits

UI components adapted from [React Bits](https://reactbits.dev) by [David Haz](https://github.com/DavidHDev/react-bits), under MIT + Commons Clause.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and ADR 0022.

## License

The project license has not been specified in this README. See the repository's license file, if available, for applicable terms.

## Contact

**RMIT Vietnam FinTech Club**

- [GitHub Organisation](https://github.com/rmitvietnamfintechclub)
- [FinThropic Repository](https://github.com/rmitvietnamfintechclub/FinThropic)
- [Live Application](https://finthropic.vercel.app)

---

<div align="center">

Built by **RMIT Vietnam FinTech Club** with love.

</div>
