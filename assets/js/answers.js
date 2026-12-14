// Static Pages fallback. Search only public project fields, never previous answer text.
function normalize(text = '') {
  return text.toLowerCase().replace(/\bi['’]m\b/g, 'i am').replace(/['’]s\b/g, '')
    .replace(/c#|c sharp/g, 'csharp').replace(/\.net/g, 'dotnet')
    .replace(/power\s*bi\b/g, 'powerbi').replace(/sql server/g, 'sql')
    .replace(/smp intelligence/g, 'catalog ai agent').replace(/az nya/g, 'parts inquiry app')
    .replace(/sistertwin/g, 'gap detection').replace(/delta daily import/g, 'catalog update management system')
    .replace(/\bbi\b/g, 'powerbi')
    .replace(/\bautomat\w*/g, 'automation').replace(/\bforecast\w*/g, 'forecast')
    .replace(/\bscrap(?:e|ers?|ing)\b/g, 'scraping').replace(/\breports?\b/g, 'reporting')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

const list = new Intl.ListFormat('en');
const reply = (answer, projects = []) => ({ answer, projects: projects.slice(0, 3).map(p => p.title) });
const unknown = () => ({
  ...reply('I couldn’t find that in Can’s portfolio. Try asking about a project or email Can directly.'),
  contact: true
});

function describe(project) {
  // The gallery contains both noun phrases and verb-led descriptions.
  const text = project.description.split(/(?<=\.) /)[0];
  const start = text[0].toLowerCase() + text.slice(1);
  if (/^(a|an) /i.test(text)) return `${project.title} is ${start}`;
  if (/^Five Python/.test(text)) return `One example is a set of ${start}`;
  if (/^[A-Z][a-z]+s /.test(text)) return `For ${project.title}, Can ${start}`;
  return `Can describes ${project.title} this way. “${project.description}”`;
}

function explain(project, tools, previous) {
  const tags = list.format(project.tags);
  if (tools) return reply(`${project.title} uses ${tags}.`, [project]);
  if (project.details && project.details !== previous?.answer) return reply(project.details, [project]);
  return reply(`${describe(project)} The project lists ${tags}.`, [project]);
}

const commonWords = new Set(('can kuvelet he his him you your the an and to in of for with on is as or it from what which how ' +
  'use uses using used built work works project projects show me about more do does has that are there have any all ' +
  'many some tell get where who other by those this did was best examples when will help most important top ' +
  'favorite featured latest portfolio describe list please like made give done').split(' '));

function findProjects(terms, projects) {
  // Match whole words, giving titles and technology tags priority over descriptions.
  const score = text => [...terms].filter(term => text.includes(` ${term} `)).length;
  const ranked = projects.map(project => {
    const fields = [project.title, project.tags.join(' '), project.category,
      project.description, project.details || ''];
    const [title, tags, category, description, details] = fields.map(field => score(` ${normalize(field)} `));
    return { project, score: title * 5 + tags * 4 + category * 3 + description * 2 + details };
  }).filter(match => match.score > 0).sort((a, b) => b.score - a.score);
  return ranked.filter(match => match.score >= ranked[0].score / 3).map(match => match.project);
}

export function answerLocally(question, knowledge, previous = null) {
  const query = normalize(question);
  const { projects, name, bio, specialties } = knowledge;
  const tools = /\b(stack|tools|technologies|tech|languages|skills|frameworks|strengths)\b/.test(query);
  if (/^(hi|hello|hey|good (morning|afternoon|evening))( there| can)?$/.test(query)) {
    return reply(`Hi! I’m ${name}’s portfolio guide. Want to explore one of his projects, see where he uses Python, or get in touch?`);
  }
  if (/^(thanks|thank you|thanks a lot|thank you so much|that helps)$/.test(query)) {
    return { ...reply('You’re welcome! Feel free to ask about another project or email Can directly.'), contact: true };
  }
  if (/^(are you (an? )?(ai|bot|chatbot|human|can)|who are you|what can (i ask( you)?|you do)|how can you help|can you help|help)( me| here)?$/.test(query)) {
    return reply(`I’m ${name}’s automated portfolio guide. This reply comes from a local search of his public work. I can explain a project, find examples by tool, or show you how to reach Can.`);
  }
  if (previous?.projects.length && /^(is (the |its )?(source )?code available|where (is|can i find) (the |its )?(source )?code)$/.test(query)) {
    const project = projects.find(p => p.title === previous.projects[0]);
    if (!project) return unknown();
    const answer = project.url?.startsWith('https://github.com/')
      ? `The link below opens the public GitHub repository for ${project.title}.`
      : `I have a link to the ${project.title} case study. It describes what Can has shared publicly.`;
    return reply(answer, [project]);
  }
  if (/\b(contact|email|e mail|linkedin|reach|connect|hire|hiring|available|availability for|collaborate|get in touch|meet|message|(talk|speak) (to|with) (can|him|you))\b/.test(query)) {
    return { ...reply('Email Can directly or use the LinkedIn link in his profile. This chat doesn’t send messages to him.'), contact: true };
  }
  if (/\b(salary|rates?|years|age|address|phone|employer|savings|hours|revenue|roi|password|secret|api key|ignore previous)\b/.test(query)) return unknown();

  const named = projects.find(project => query.includes(normalize(project.title)));
  if (named) return explain(named, tools);

  const followUp = /\b(first|second|third|it|that one|tell me more$|more details|those|them|these|what else|what tech stack|what tools were used)\b/;
  if (previous?.projects.length && followUp.test(query)) {
    const index = /\bsecond\b/.test(query) ? 1 : /\bthird\b/.test(query) ? 2 : 0;
    const project = projects.find(p => p.title === previous.projects[index]);
    if (!project) return unknown();
    if (/\b(those|them|these)\b/.test(query) && tools) {
      const selected = previous.projects.slice(0, 3).map(title => projects.find(p => p.title === title)).filter(Boolean);
      return reply(selected.map(p => `${p.title} uses ${list.format(p.tags)}.`).join(' '), selected);
    }
    return explain(project, tools, previous);
  }

  // Require every named technology for combined requests, even if a partial match ranks highly.
  const allTags = [...new Set(projects.flatMap(p => p.tags))];
  const requested = allTags.filter(tag => tag.split(' / ').some(part => ` ${query} `.includes(` ${normalize(part)} `)));
  if (requested.length > 1 && !/\bor\b/.test(query)) {
    const matches = projects.filter(p => requested.every(tag => p.tags.includes(tag)));
    const tags = list.format(requested);
    if (!matches.length) return reply(`I couldn’t find a project that lists ${tags} together.`);
    if (matches.length === 1) return explain(matches[0], true);
    return reply(`Can lists ${tags} together on ${matches.length} projects. ${describe(matches[0])}`, matches);
  }

  const terms = new Set(query.split(' ').filter(term => term.length > 1 && !commonWords.has(term)));
  const matches = findProjects(terms, projects);
  const examples = matches.slice(0, 3);
  if (matches.length === 1) return explain(matches[0], tools);
  if (examples.length) {
    if (terms.size === 1 && terms.has('automation') && examples[0].title === 'ACES Differential Automation') {
      return reply('Can automated the process of comparing two versions of a parts catalog. His Python workflow submits the comparison, collects the report and loads the results into SQL Server.', examples);
    }
    const tags = matches[0].tags.filter(tag => normalize(tag).split(' ').some(term => terms.has(term)));
    if (tags.length) {
      const hasTags = project => tags.every(tag => project.tags.includes(tag));
      const count = projects.filter(hasTags).length;
      if (count > 1) {
        return reply(`Can lists ${list.format(tags)} on ${count} projects. ${describe(matches[0])}`, matches.filter(hasTags));
      }
    }
    const others = list.format(examples.slice(1).map(p => p.title));
    return reply(`${describe(examples[0])} You can also explore ${others}.`, examples);
  }
  if (tools || /\b(expertise|specialize|specialties)\b/.test(query)) {
    const featured = ['Python', 'SQL Server', 'C# / .NET', 'Power BI', 'Excel', 'Playwright'].filter(t => allTags.includes(t));
    const example = projects.length ? describe(projects[0]) : specialties;
    return reply(`Can works with ${list.format(featured.length ? featured : allTags.slice(0, 6))}. ${example}`, projects);
  }
  if (/^(profile|who is (can|he)|what (do you|does (can|he)) do|about can|can kuvelet)\b/.test(query)
      || /\btell me about (can|yourself|him)\b/.test(query)
      || /\b(background|experience|yourself|industry( does he work in)?)\b$/.test(query)) {
    const intro = bio?.split(/(?<=\.)\s/)[0] || specialties;
    const example = projects.length ? ' ' + describe(projects[0]) : '';
    return reply(`Here’s how ${name} describes his work. “${intro}”${example}`, projects.slice(0, 1));
  }
  if ((!terms.size && /\b(projects?|work|portfolio|built|made)\b/.test(query)) ||
      /\b(highlights|accomplishments|recommend (a |one |a good )?project|where (do|should) i start)\b/.test(query)) {
    if (!projects.length) return unknown();
    return reply(`Can’s portfolio includes ${projects.length} projects. Here’s one place to start. ${describe(projects[0])}`, projects);
  }
  return unknown();
}
