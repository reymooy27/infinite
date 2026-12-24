export const CODING_TERMS = `
  2fa agent agile ai aks amend android angular ansible anthropic api appwrite
  apt argocd asana assistant auth authentication authorization awk aws azure babel backend
  backlog backup balancer baremetal base64 bash batch bcrypt bdd benchmark bitbucket bootstrap
  branch brew bucket bug build bun bundler cache cargo cd cdk cdn
  changelog chatgpt checkout chmod chore chown ci circleci claude cli clickup client
  clone cloud cloudflare cloudformation cloudfront cloudinary cloudwatch cluster code coding colab commit
  compiler composer config configmap conflict confluence container containerd containerization context cookie copilot
  cors coverage cplusplus cpp cron crontab crud csharp csrf css curl cursor
  cypress daemonset database datadog dataset debug debugging deep deepseek deno deploy deployment
  deserialization dev developer development devops df diff dig discord dnf dns docker
  dockerfile dotnet du e2e ec2 ecr ecs edge eks elasticsearch emacs embedding
  encryption endpoint engineer enhancement epic error eslint etl export fargate feature fetch
  figma find finetuning firebase firewall fix fixture fluentd flutter flux flyio fork
  formatter framework free frontend fullstack gateway gcp gemini git github gitignore gitlab
  gke go golang gpg gpt gradle grafana graphql grep grpc hardware hash
  head helm heroku history hook hotfix html htop http http2 https huggingface
  hypervisor iam inference ingress install integration intellij interpreter ios iptables issue jaeger
  java javascript jdk jenkins jest jira jre json junit jupyter jvm jwt
  k3s k8s k9s kafka kanban kibana kill kotlin kubectl kubernetes lambda laravel
  latency learning less library lint linter linux llm load loadbalancer localhost log
  logging login logout logstash machine mailgun maven mcp md5 memcached merge mfa
  microservice microservices midtrans migration minify minikube mkdir ml mocha mock mongodb monitoring
  monolith monorepo mysql namespace nano ndk neovim netcat netlify netstat network neural
  newrelic nextjs ngecommit ngedebug ngedeploy ngemerge ngepull ngepush ngerefactor ngetest ngetesting nginx
  ngoding ngoprek node nodejs nosql notebook notion npm nslookup nuget numpy nuxt
  oauth oauth2 observability ollama openai openapi openshift openssl opsgenie optimization orchestration origin
  orm package pacman pagerduty pandas parser password patch performance php ping pip
  pipeline planetscale playwright pnpm pod podman poetry port postgres postgresql postman postmark
  pr precommit prettier prod production profiler profiling programmer programming prometheus prompt proxy
  ps pull pulumi push pycharm pytest python pytorch query queue rabbitmq rag
  rails railway rancher rds react reactjs rebase redis refactor refactoring regex release
  remote render replicaset repo repository resend reset rest restful restore retrospective reverse
  revert review rollback route53 rpc rsync ruby runtime rust s3 sanitize scalability
  scheduler schema scp screen scrum scss sdk secret security sed selenium semantic
  sendgrid sentry serialization server serverless session sha256 shell signin signup slack socat
  socket software spinnaker splunk sprint sql sqlite squash ssh sshkeygen ssl sso
  stackdriver stage staged staging standup stash statefulset story stream stripe stub submodule
  subnet subtask sudo supabase svelte swagger swift sync syntax systemd tag tailwind
  tdd tee tekton tensorflow terraform test throughput ticket timestamp timezone tls tmux
  token touch traceroute tracing training transformer transpiler travis trello twilio typescript ufw
  uname unstaged update upgrade upstash upstream url utc uuid uv vagrant validation
  vector vercel version vim virtualization vite vitest vm vpc vpn vscode vue
  vuejs webhook webpack websocket webstorm wget which whoami worker workflow worktree xargs
  xcode xendit xss yaml yarn yum
`
  .trim()
  .split(/\s+/);

const DISPLAY: Record<string, string> = {
  "2fa": "2FA",
  api: "API",
  aws: "AWS",
  azure: "Azure",
  bitbucket: "Bitbucket",
  chatgpt: "ChatGPT",
  ci: "CI",
  circleci: "CircleCI",
  claude: "Claude",
  cloudflare: "Cloudflare",
  cloudformation: "CloudFormation",
  cloudfront: "CloudFront",
  cloudwatch: "CloudWatch",
  copilot: "Copilot",
  cors: "CORS",
  cplusplus: "C++",
  cpp: "C++",
  csharp: "C#",
  csrf: "CSRF",
  css: "CSS",
  deepseek: "DeepSeek",
  devops: "DevOps",
  docker: "Docker",
  dockerfile: "Dockerfile",
  dotnet: ".NET",
  ec2: "EC2",
  ecr: "ECR",
  ecs: "ECS",
  eks: "EKS",
  elasticsearch: "Elasticsearch",
  eslint: "ESLint",
  flutter: "Flutter",
  gcp: "GCP",
  git: "Git",
  github: "GitHub",
  gitignore: ".gitignore",
  gitlab: "GitLab",
  go: "Go",
  golang: "Golang",
  graphql: "GraphQL",
  grpc: "gRPC",
  helm: "Helm",
  html: "HTML",
  http: "HTTP",
  https: "HTTPS",
  huggingface: "Hugging Face",
  iam: "IAM",
  ios: "iOS",
  java: "Java",
  javascript: "JavaScript",
  jwt: "JWT",
  k3s: "K3s",
  k8s: "K8s",
  kafka: "Kafka",
  kotlin: "Kotlin",
  kubectl: "kubectl",
  kubernetes: "Kubernetes",
  laravel: "Laravel",
  llm: "LLM",
  mcp: "MCP",
  mongodb: "MongoDB",
  mysql: "MySQL",
  nextjs: "Next.js",
  nginx: "NGINX",
  nodejs: "Node.js",
  oauth: "OAuth",
  oauth2: "OAuth2",
  ollama: "Ollama",
  openai: "OpenAI",
  openapi: "OpenAPI",
  playwright: "Playwright",
  postgres: "Postgres",
  postgresql: "PostgreSQL",
  pr: "PR",
  prettier: "Prettier",
  python: "Python",
  rabbitmq: "RabbitMQ",
  rag: "RAG",
  rds: "RDS",
  react: "React",
  reactjs: "React.js",
  redis: "Redis",
  route53: "Route 53",
  ruby: "Ruby",
  rust: "Rust",
  s3: "S3",
  sdk: "SDK",
  sql: "SQL",
  sqlite: "SQLite",
  ssh: "SSH",
  ssl: "SSL",
  supabase: "Supabase",
  svelte: "Svelte",
  swift: "Swift",
  tailwind: "Tailwind",
  tdd: "TDD",
  terraform: "Terraform",
  tls: "TLS",
  typescript: "TypeScript",
  vite: "Vite",
  vpc: "VPC",
  vue: "Vue",
  vuejs: "Vue.js",
  webhook: "webhook",
  websocket: "WebSocket",
  xcode: "Xcode",
  yaml: "YAML",
  yarn: "Yarn",
};

const TERM_MAP = new Map<string, string>();
for (const term of CODING_TERMS) TERM_MAP.set(term, DISPLAY[term] ?? term);

export const CODING_PROMPT = "Transkripsi perintah coding dan istilah teknis: API CSS HTML json YAML SQL SSH SSL TLS CI cd PR CORS CSRF Git GitHub GitLab Docker Dockerfile Kubernetes kubectl K8s Helm Node.js npm pnpm TypeScript JavaScript Next.js GraphQL OpenAPI swagger Postgres PostgreSQL MySQL MongoDB Redis SQLite Elasticsearch Kafka RabbitMQ NGINX systemd AWS Azure GCP Cloudflare Terraform ansible jenkins CircleCI argocd LLM OpenAI anthropic Claude ChatGPT DeepSeek Ollama Hugging Face Copilot RAG MCP webhook WebSocket OAuth JWT bcrypt";

export function applyCodingVocabulary(text: string): string {
  const matches = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
  let out = "";
  let last = 0;
  let i = 0;
  while (i < matches.length) {
    let advanced = false;
    for (let size = Math.min(3, matches.length - i); size >= 1; size--) {
      let key = "";
      let adjacent = true;
      for (let j = 0; j < size; j++) {
        const current = matches[i + j]!;
        if (size > 1 && current[0].length < 2) {
          adjacent = false;
          break;
        }
        if (j > 0) {
          const prev = matches[i + j - 1]!;
          const gap = text.slice((prev.index ?? 0) + prev[0].length, current.index ?? 0);
          if (!/^[\s._-]+$/.test(gap)) {
            adjacent = false;
            break;
          }
        }
        key += current[0].toLowerCase();
      }
      if (!adjacent) continue;
      const canonical = TERM_MAP.get(key);
      if (!canonical) continue;
      const first = matches[i]!;
      const final = matches[i + size - 1]!;
      const start = first.index ?? 0;
      const end = (final.index ?? 0) + final[0].length;
      if (size === 1 && text.slice(start, end) === canonical) {
        i += 1;
        advanced = true;
        break;
      }
      out += text.slice(last, start) + canonical;
      last = end;
      i += size;
      advanced = true;
      break;
    }
    if (!advanced) i += 1;
  }
  out += text.slice(last);
  return out;
}
