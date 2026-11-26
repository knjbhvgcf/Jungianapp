import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { parseGuideBlock, parseGuideInline, type GuideDiagram } from './src/lib/guideMarkup.ts'
import { canonicalUrl } from './src/lib/site.ts'
import { FUNCTION_LIST } from './src/data/functions.ts'
import { writeSitemap } from './sitemap.ts'
import { checkSeo } from './seoGuard.ts'

type Guide = {
  slug: string
  seoTitle: string
  seoDescription: string
  eyebrow: string
  title: string
  stat: string
  lede: string
  sections: { heading: string; paragraphs: string[] }[]
}

function lostHtml() {
  return `<section class="section"><div class="wrap screen empty-state"><h1 class="serif-title">Lost</h1><p class="mono-stat">page not found</p><p>That URL is not part of this quiz, so head home or start the test.</p><p><a href="/">Home</a> · <a href="/quiz/">Take the quiz</a></p></div></section>`
}

function workspaceHtml(title: string, lede: string) {
  return `<section class="section"><div class="wrap screen"><h1 class="serif-title">${escapeHtml(title)}</h1><p class="lede">${escapeHtml(lede)}</p><p><a href="/quiz/">Begin the quiz</a></p></div></section>`
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function inlineHtml(text: string) {
  return parseGuideInline(text)
    .map((part) => {
      const value = escapeHtml(part.value)
      if (part.type === 'strong') return `<strong>${value}</strong>`
      if (part.type === 'em') return `<em>${value}</em>`
      return value
    })
    .join('')
}

function cellHtml(cell: { code: string; note: string }) {
  const note = cell.note ? `<span class="guide-figure__note">${escapeHtml(cell.note)}</span>` : ''
  return `<strong class="guide-figure__code">${escapeHtml(cell.code)}</strong>${note}`
}

function diagramHtml(diagram: GuideDiagram) {
  const caption = diagram.caption
    ? `<figcaption>${escapeHtml(diagram.caption)}</figcaption>`
    : ''
  const className = `guide-figure guide-figure--${diagram.kind}`
  const cells = diagram.columns.flat()

  if (diagram.kind === 'pairs') {
    const labels = diagram.caption.split('|').map((item) => item.trim()).filter(Boolean)
    const groups = diagram.columns.length > 1 ? diagram.columns : [cells]
    const body = groups
      .map((group, index) => {
        const label = labels[index]
          ? `<p class="guide-figure__label">${escapeHtml(labels[index])}</p>`
          : ''
        const items = group
          .map(
            (cell) =>
              `<li><strong>${escapeHtml(cell.code)}</strong><span class="guide-figure__rail" aria-hidden="true"></span><strong>${escapeHtml(cell.note || cell.code)}</strong></li>`,
          )
          .join('')
        return `<div>${label}<ul>${items}</ul></div>`
      })
      .join('')
    return `<figure class="${className}">${body}</figure>`
  }

  if (diagram.kind === 'split') {
    const labels = diagram.caption.split('|').map((item) => item.trim()).filter(Boolean)
    const columns = diagram.columns
      .map((column, index) => {
        const heading = labels[index]
          ? `<p class="guide-figure__label">${escapeHtml(labels[index])}</p>`
          : ''
        const items = column.map((cell) => `<li>${cellHtml(cell)}</li>`).join('')
        return `<div>${heading}<ul>${items}</ul></div>`
      })
      .join('')
    return `<figure class="${className}"><div class="guide-figure__split">${columns}</div></figure>`
  }

  if (diagram.kind === 'stack' || diagram.kind === 'roles') {
    const items = cells.map((cell) => `<li>${cellHtml(cell)}</li>`).join('')
    return `<figure class="${className}">${caption}<ol>${items}</ol></figure>`
  }

  if (diagram.kind === 'stacks') {
    const columns = cells
      .map((cell) => {
        const rungs = cell.note
          .split(/\s+/)
          .filter(Boolean)
          .map((rung) => `<li>${escapeHtml(rung)}</li>`)
          .join('')
        return `<div><p class="guide-figure__label">${escapeHtml(cell.code)}</p><ol>${rungs}</ol></div>`
      })
      .join('')
    return `<figure class="${className}">${columns}</figure>`
  }

  if (diagram.kind === 'rules') {
    const rhythms = cells
      .map((cell) => {
        const letters = cell.code
          .split('')
          .map((letter) => `<span>${escapeHtml(letter)}</span>`)
          .join('')
        return `<p class="guide-figure__rhythm" aria-label="${escapeHtml(cell.code)}">${letters}</p>`
      })
      .join('')
    return `<figure class="${className}">${caption}${rhythms}</figure>`
  }

  if (diagram.kind === 'names') {
    const items = cells
      .map((cell) => {
        const inward = /i$/i.test(cell.code)
        const turn = inward ? '←' : '→'
        return `<li><strong>${escapeHtml(cell.code)}</strong><span class="guide-figure__turn" aria-hidden="true">${turn}</span><span class="guide-figure__note">${escapeHtml(cell.note)}</span></li>`
      })
      .join('')
    return `<figure class="${className}"><ul>${items}</ul></figure>`
  }

  const items = cells.map((cell) => `<li>${cellHtml(cell)}</li>`).join('')
  return `<figure class="${className}">${caption}<ul>${items}</ul></figure>`
}

function blockHtml(text: string) {
  const block = parseGuideBlock(text)
  if (block.type === 'diagram') return diagramHtml(block)
  return `<p>${inlineHtml(block.text)}</p>`
}

function articleHtml(guide: Guide) {
  const lede = guide.lede
    .split(/\n\n+/)
    .map((paragraph) => `<p class="lede">${inlineHtml(paragraph)}</p>`)
    .join('')
  const sections = guide.sections
    .map((section) => {
      const heading = section.heading
        ? `<h2>${escapeHtml(section.heading)}</h2>`
        : ''
      const paragraphs = section.paragraphs.map((paragraph) => blockHtml(paragraph)).join('')
      return `${heading}${paragraphs}`
    })
    .join('')

  const cta = '<p><a href="/quiz/">Begin the quiz</a></p>'
  return `<article class="section"><div class="wrap prose"><p class="eyebrow">${escapeHtml(guide.eyebrow)}</p><h1 class="serif-title">${escapeHtml(guide.title)}</h1><p class="mono-stat">${escapeHtml(guide.stat)}</p>${lede}${sections}${cta}</div></article>`
}

type TypePage = {
  code: string
  title: string
  name: string
  stack: string[]
  summary: string
  image?: string
  populationPercent?: number
}

const STACK_LABELS = ['Hero', 'Parent', 'Child', 'Inferior']

function populationShare(percent: number | undefined) {
  return percent != null && Number.isFinite(percent) ? `about ${percent}% of people` : ''
}

function typeCard(type: TypePage) {
  const img = type.image
    ? `<img src="${escapeHtml(type.image)}" alt="" class="sketch type-portrait sketch--mini">`
    : ''
  const share = populationShare(type.populationPercent)
  const pop = share ? `<span class="type-index__pop">${escapeHtml(share)}</span>` : ''
  return `<li><a href="/types/${type.code.toLowerCase()}/">${img}<strong>${escapeHtml(type.code)}</strong><span>${escapeHtml(type.title)}</span>${pop}</a></li>`
}

function typesIndexHtml(types: TypePage[], populationNote: string) {
  const note = populationNote ? `<p class="note">${escapeHtml(populationNote)}</p>` : ''
  return `<article class="section"><div class="wrap prose"><p class="eyebrow">sprouts</p><h1 class="serif-title">Sixteen sprouts</h1><p class="lede">Each sprout represents a leading function and the function that supports it—a little character you can meet before you take the quiz, or return to afterwards. Each character is built around the particular way those functions orient the psyche.</p><ul class="type-index">${types.map(typeCard).join('')}</ul>${note}<p><a href="/quiz/">Begin the quiz</a></p></div></article>`
}

function typePageHtml(type: TypePage, types: TypePage[], populationNote = '') {
  const stack = type.stack
    .map(
      (id, index) =>
        `<li><span class="archetype-stack__label">${STACK_LABELS[index] ?? ''}</span><span>${escapeHtml(id)}</span></li>`,
    )
    .join('')
  const img = type.image
    ? `<img src="${escapeHtml(type.image)}" alt="${escapeHtml(`${type.code} ${type.title}`)}" class="sketch type-portrait">`
    : ''
  const others = types.filter((item) => item.code !== type.code).map(typeCard).join('')
  const share = populationShare(type.populationPercent)
  const statShare = share ? ` · ${escapeHtml(share)}` : ''
  const note = populationNote ? `<p class="note">${escapeHtml(populationNote)}</p>` : ''
  return `<article class="section type-page"><header class="wrap screen dossier-hero">${img}<p class="eyebrow">sprout</p><h1 class="serif-title">${escapeHtml(type.code)} — ${escapeHtml(type.title)}</h1><p class="mono-stat">${escapeHtml(type.code.toLowerCase())} · ${escapeHtml(type.name.toLowerCase())}${statShare}</p><p class="lede">${escapeHtml(type.summary)}</p><p><a href="/quiz/">Begin the quiz</a> · <a href="/types/">All sprouts</a></p></header><div class="wrap prose"><h2>Cognitive stack</h2><ul class="archetype-stack">${stack}</ul><p>How a four-letter code becomes this stack, and what each position is for: <a href="/four-letter-code/">The four-letter code</a> · <a href="/function-stack/">The function stack</a> · <a href="/type-theory/">Type theory</a>.</p>${note}</div><div class="wrap prose"><h2>The other sprouts</h2><ul class="type-index">${others}</ul></div></article>`
}

type HomeCopy = {
  seoTitle: string
  seoDescription: string
  title: string
  stat: string
  lede: string
  beginQuiz: string
  howHeading: string
  steps: { title: string; body: string }[]
  functionsHeading: string
  functionsIntro: string
  faqHeading: string
  faq: { q: string; a: string }[]
  ctaHeading: string
}

function citeBook(text: string) {
  return escapeHtml(text).replaceAll('Psychological Types', '<cite>Psychological Types</cite>')
}

function homeHtml(home: HomeCopy, guides: Guide[], landing?: Guide) {
  const heroTitle = landing?.title ?? home.title
  const heroStat = landing?.stat ?? home.stat
  const lede = (landing?.lede ?? home.lede)
    .split(/\n\n+/)
    .map((paragraph) => `<p class="lede">${landing ? inlineHtml(paragraph) : citeBook(paragraph)}</p>`)
    .join('')
  const steps = home.steps
    .map(
      (step) =>
        `<li><h3>${escapeHtml(step.title)}</h3><p>${escapeHtml(step.body)}</p></li>`,
    )
    .join('')
  const functions = FUNCTION_LIST.map(
    (fn) =>
      `<article class="function-card"><div class="function-card__badge">${escapeHtml(fn.id)}</div><h3>${escapeHtml(fn.name)}</h3><p class="function-card__role">${escapeHtml(fn.role)}</p><p>${escapeHtml(fn.description)}</p></article>`,
  ).join('')
  const extra = landing
    ? landing.sections
        .map((section) => {
          const heading = section.heading ? `<h2>${escapeHtml(section.heading)}</h2>` : ''
          const paragraphs = section.paragraphs.map((paragraph) => blockHtml(paragraph)).join('')
          return `${heading}${paragraphs}`
        })
        .join('')
    : ''
  const listed = landing ? guides.filter((guide) => guide.slug !== landing.slug) : guides
  const reading = listed
    .map(
      (guide) =>
        `<li><a href="/${guide.slug}/"><strong>${escapeHtml(guide.title)}</strong></a><p>${escapeHtml(guide.seoDescription)}</p></li>`,
    )
    .join('')
  const faqItems = landing
    ? [
        {
          q: 'What is a Jungian cognitive functions test?',
          a: 'You rate fifty-two statements; the site scores Jung’s eight function-attitudes in your browser, then suggests a likely type. The quiz does not need an account, and the letters, if they appear, are a name for the stack — not the thing that was measured.',
        },
        ...home.faq.filter((item) => item.q !== 'What is Jungology?'),
      ]
    : home.faq
  const faq = faqItems
    .map((item) => `<h3>${escapeHtml(item.q)}</h3><p>${escapeHtml(item.a)}</p>`)
    .join('')
  return `<section class="hero"><div class="wrap screen"><h1 class="serif-title">${escapeHtml(heroTitle)}</h1><p class="mono-stat">${escapeHtml(heroStat)}</p>${lede}<p><a href="/quiz/">${escapeHtml(home.beginQuiz)}</a></p></div></section><section class="section"><div class="wrap"><h2>${escapeHtml(home.howHeading)}</h2><ol class="steps">${steps}</ol></div></section><section class="section section--alt"><div class="wrap"><h2>${escapeHtml(home.functionsHeading)}</h2><p class="section__intro">${citeBook(home.functionsIntro)}</p><div class="function-grid">${functions}</div></div></section>${extra ? `<section class="section"><div class="wrap prose">${extra}</div></section>` : ''}<section class="section"><div class="wrap"><h2>Further reading</h2><ul class="guide-index">${reading}</ul></div></section><section class="section"><div class="wrap narrow"><h2>${escapeHtml(home.faqHeading)}</h2>${faq}<p>${escapeHtml(home.ctaHeading)}</p><p><a href="/quiz/">${escapeHtml(home.beginQuiz)}</a></p></div></section>`
}

function indexHtml(guides: Guide[]) {
  const items = guides
    .map(
      (guide) =>
        `<li><a href="/${guide.slug}/"><strong>${escapeHtml(guide.title)}</strong></a><p>${escapeHtml(guide.seoDescription)}</p></li>`,
    )
    .join('')
  return `<article class="section"><div class="wrap prose"><p class="eyebrow">guides</p><h1 class="serif-title">Guides</h1><p class="lede">Type theory, the four-letter code, the function stack, and short readings of Jung’s function-attitudes, written so you can take the quiz with a clearer sense of what is being measured.</p><ul>${items}</ul><p><a href="/quiz/">Begin the quiz</a></p></div></article>`
}

function setRoot(html: string, body: string) {
  const open = '<div id="root">'
  const start = html.indexOf(open)
  if (start === -1) {
    throw new Error('prerender: missing <div id="root">')
  }
  let index = start + open.length
  let depth = 1
  while (index < html.length && depth > 0) {
    const nextOpen = html.indexOf('<div', index)
    const nextClose = html.indexOf('</div>', index)
    if (nextClose === -1) {
      throw new Error('prerender: unclosed #root')
    }
    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth += 1
      index = nextOpen + 4
      continue
    }
    depth -= 1
    if (depth === 0) {
      return `${html.slice(0, start)}<div id="root">${body}</div>${html.slice(nextClose + 6)}`
    }
    index = nextClose + 6
  }
  throw new Error('prerender: unclosed #root')
}

function applyShell(
  template: string,
  title: string,
  description: string,
  body: string,
  pagePath: string,
  robots = 'index,follow',
  keepJsonLd = false,
) {
  const url = canonicalUrl(pagePath)
  const jsonLd = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    description,
    url,
    isPartOf: { '@type': 'WebSite', name: 'Jungology', url: 'https://jungology.com/' },
  })}</script>`
  let html = setRoot(template, body)
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(
      /<meta\s+name="description"[\s\S]*?content="[^"]*"/,
      `<meta name="description" content="${escapeHtml(description)}"`,
    )
    .replace(/<meta\s+name="robots"[\s\S]*?content="[^"]*"/, `<meta name="robots" content="${robots}"`)
    .replace(
      /<meta\s+property="og:title"[\s\S]*?content="[^"]*"/,
      `<meta property="og:title" content="${escapeHtml(title)}"`,
    )
    .replace(
      /<meta\s+property="og:description"[\s\S]*?content="[^"]*"/,
      `<meta property="og:description" content="${escapeHtml(description)}"`,
    )
    .replace(/<meta\s+property="og:url"[\s\S]*?content="[^"]*"/, `<meta property="og:url" content="${url}"`)
    .replace(
      /<meta\s+name="twitter:title"[\s\S]*?content="[^"]*"/,
      `<meta name="twitter:title" content="${escapeHtml(title)}"`,
    )
    .replace(
      /<meta\s+name="twitter:description"[\s\S]*?content="[^"]*"/,
      `<meta name="twitter:description" content="${escapeHtml(description)}"`,
    )
    .replace(/<link\s+rel="canonical"[\s\S]*?href="[^"]*"/, `<link rel="canonical" href="${url}"`)
  if (!keepJsonLd) {
    html = html
      .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>\s*/g, '')
      .replace('</head>', `    ${jsonLd}\n  </head>`)
  }
  return html
}

export function prerenderGuidesPlugin(): Plugin {
  return {
    name: 'prerender-guides',
    closeBundle() {
      const dist = path.resolve(process.cwd(), 'dist')
      const indexPath = path.join(dist, 'index.html')
      if (!fs.existsSync(indexPath)) return

      const template = setRoot(fs.readFileSync(indexPath, 'utf8'), '')
      const guides = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'src/content/guides.json'), 'utf8'),
      ) as Guide[]

      const writePage = (
        slug: string,
        title: string,
        description: string,
        body: string,
        robots?: string,
      ) => {
        const dir = path.join(dist, slug)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(
          path.join(dir, 'index.html'),
          applyShell(template, title, description, body, `/${slug}`, robots),
        )
      }

      writePage(
        'guides',
        'Jungian function guides | Jung Functions Quiz',
        'Jungian type theory, the four-letter code, the function stack, Jung’s eight function-attitudes, and how this quiz differs from MBTI.',
        indexHtml(guides),
      )

      for (const guide of guides) {
        if (guide.slug === 'jungian-cognitive-functions-test') continue
        writePage(guide.slug, `${guide.seoTitle} | Jung Functions Quiz`, guide.seoDescription, articleHtml(guide))
      }

      const types = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'src/content/types.json'), 'utf8'),
      ) as TypePage[]
      const pages = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'src/content/pages.json'), 'utf8'),
      ) as {
        home: HomeCopy
        typesPage?: { populationNote?: string }
        about: { seoTitle: string; seoDescription: string; title: string; lede: string }
        paywall: {
          mapPage: { seoLockedTitle: string; seoDescription: string }
        }
      }

      writePage(
        'types',
        'Sixteen sprouts | Jung Functions Quiz',
        'Each sprout represents a leading function and the function that supports it — a little character you can meet before you take the quiz, or return to afterwards.',
        typesIndexHtml(types, pages.typesPage?.populationNote ?? ''),
      )

      for (const type of types) {
        writePage(
          `types/${type.code.toLowerCase()}`,
          `${type.code} ${type.title} | Jung Functions Quiz`,
          type.summary,
          typePageHtml(type, types, pages.typesPage?.populationNote ?? ''),
        )
      }

      writePage(
        'legal',
        'Notes on buying | Jung Functions Quiz',
        'What Jungology sells, how unlock keys work, refunds, and that quiz answers stay in your browser.',
        `<article class="section"><div class="wrap prose"><p class="eyebrow">jungology</p><h1 class="serif-title">Notes on buying</h1><p class="lede">The Jung Functions Quiz, the eight scores, and the choice of lead and support stay free. Jungology App is optional: seven days free, then $10 USD/month, cancel anytime. Your Type in Depth is paused on the public site for now. Existing keys still open the reading in this browser.</p><h2>What you are buying</h2><p>Jungology App is an email account for people, journal hours, and the type you keep. Start the 7-day trial on Stripe first. The account is created from the email you enter there, and the rooms close when the Stripe period ends. Earlier Type in Depth purchases were a one-time Beebe reading of the stack you scored.</p><h2>Keys</h2><p>If you already have a Stripe key, that key still unlocks the reading in this browser.</p><h2>Refunds</h2><p>Jungology App bills monthly after the trial; cancel on Stripe and nothing later is charged. Stripe handles the card; Jungology does not store card numbers.</p><h2>Privacy</h2><p>Quiz answers stay in this browser session. They are not sent to a server. Jungology App is optional: a sign-in link by email can keep type, people, and journal for that address. After a finished quiz, the site may record which type was suggested and which stack you left on the results page, as counts only. Cloudflare and Google Analytics may count page views, not answers.</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
      )

      const landing = guides.find((guide) => guide.slug === 'jungian-cognitive-functions-test')
      if (landing) {
        writePage(
          landing.slug,
          `${landing.seoTitle} | Jung Functions Quiz`,
          landing.seoDescription,
          homeHtml(pages.home, guides, landing),
        )
      }

      writePage(
        'quiz',
        'Jung Functions Quiz | Jungology',
        'Jungology is a free online cognitive functions test. Fifty-two statements. Tap how true each one is. Enable JavaScript to take it in this page.',
        `<article class="section"><div class="wrap prose"><p class="eyebrow">quiz</p><h1 class="serif-title">Jung Functions Quiz</h1><p class="lede">Jungology is a free online cognitive functions test. Fifty-two statements. Tap how true each one is. Enable JavaScript to take it in this page.</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
      )

      writePage(
        'about',
        pages.about.seoTitle,
        pages.about.seoDescription,
        `<article class="section"><div class="wrap prose"><p class="eyebrow">method</p><h1 class="serif-title">${escapeHtml(pages.about.title)}</h1><p class="lede">${escapeHtml(pages.about.lede)}</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
      )

      writePage(
        'type-in-depth',
        pages.paywall.mapPage.seoLockedTitle,
        pages.paywall.mapPage.seoDescription,
        `<article class="section"><div class="wrap prose"><h1 class="serif-title">Your Type in Depth</h1><p class="lede">${escapeHtml(pages.paywall.mapPage.seoDescription)}</p><p>This reading is paused on the public site. Take the free quiz for the eight scores.</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
        'noindex,follow',
      )

      writePage(
        'results',
        'Your results | Jung Functions Quiz',
        'Finish the quiz to see the eight function-attitudes and the leading function.',
        `<article class="section"><div class="wrap prose"><h1 class="serif-title">Your results</h1><p class="lede">Finish the quiz to see the eight function-attitudes. Enable JavaScript to read them in this page.</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
        'noindex,follow',
      )
      writePage(
        'clarify',
        'Follow-up | Jung Functions Quiz',
        'A short follow-up when two function-attitudes score too close.',
        `<article class="section"><div class="wrap prose"><h1 class="serif-title">Follow-up</h1><p class="lede">Enable JavaScript to finish the close-pair questions.</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
        'noindex,follow',
      )
      writePage(
        'compatibility',
        'Compatibility | Jung Functions Quiz',
        'Compatibility readings are paused.',
        `<article class="section"><div class="wrap prose"><h1 class="serif-title">Compatibility</h1><p class="lede">This reading is paused for now. If you already unlocked it, enable JavaScript to open it in this browser.</p><p><a href="/quiz/">Begin the quiz</a></p></div></article>`,
        'noindex,follow',
      )
      writePage(
        'admin',
        'Edit | Jung Functions Quiz',
        'Local editor and type census. Not a public page.',
        `<article class="section"><div class="wrap prose"><h1 class="serif-title">Edit</h1><p class="lede">This page is not for public indexing.</p></div></article>`,
        'noindex,nofollow',
      )

      const workspaceOffered = process.env.VITE_WORKSPACE_OFFERED === 'true'
      const workspacePages = [
        { slug: 'workspace', title: 'Jungology App', lede: 'Start the 7-day trial to open Me, journal, library, and compare.' },
        { slug: 'workspace/join', title: 'Jungology App', lede: 'Start the 7-day trial on Stripe. The account is created from that email.' },
        { slug: 'workspace/keep', title: 'Save the snapshot', lede: 'Type and eight percentages can go to this account.' },
      ]
      for (const page of workspacePages) {
        writePage(
          page.slug,
          workspaceOffered ? `${page.title} | Jungology` : 'Page not found | Jung Functions Quiz',
          workspaceOffered ? page.lede : 'That page does not exist. Return home or take the quiz.',
          workspaceOffered ? workspaceHtml(page.title, page.lede) : lostHtml(),
          'noindex,nofollow',
        )
      }

      fs.writeFileSync(
        path.join(dist, '404.html'),
        applyShell(
          template,
          'Page not found | Jung Functions Quiz',
          'That page does not exist. Return home or take the quiz.',
          lostHtml(),
          '/404',
          'noindex,nofollow',
        ),
      )

      fs.writeFileSync(
        indexPath,
        applyShell(
          template,
          pages.home.seoTitle,
          pages.home.seoDescription,
          homeHtml(pages.home, guides),
          '/',
          'index,follow',
          true,
        ),
      )

      writeSitemap(
        guides.map((guide) => guide.slug),
        path.join(dist, 'sitemap.xml'),
      )
      checkSeo(dist)
    },
  }
}
