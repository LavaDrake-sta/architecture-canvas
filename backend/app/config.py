from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env", extra="ignore"
    )

    database_url: str = "postgresql+psycopg://canvas:canvas@127.0.0.1:5432/canvas"
    anthropic_api_key: str = ""
    ai_model: str = "claude-sonnet-5-5"
    github_token: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    # Where new project folders (git repos) are created on this computer
    workspace_dir: str = str(Path.home() / "ArchitectureCanvasProjects")
    # "Build with Claude": runs Claude Code on this computer
    claude_cmd: str = "claude"
    claude_auth: str = "subscription"  # "subscription" = your Claude login, "api_key" = ANTHROPIC_API_KEY
    run_timeout_min: int = 30
    # Sandbox: run Claude Code in a Docker container (see app/sandbox.py). "off" or "docker".
    claude_sandbox: str = "off"
    claude_image: str = "architecture-canvas/claude-runner"
    claude_code_oauth_token: str = ""  # from `claude setup-token`; lets the container use your plan
    sandbox_cpus: float = 2
    sandbox_memory: str = "4g"


settings = Settings()
