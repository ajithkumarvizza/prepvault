// Source of the UGC NET Commerce (code 08) topic structure, transcribed from the official
// UGC NET Bureau syllabus (applicable from June 2019):
//   https://www.ugcnetonline.in/syllabus-new.php → Commerce (08) English
// Chapters group the official bullet points; topics are question-bank units (each gets
// Beginner / Moderate / High practice). Subtopics keep the official wording. Topics or
// subtopics marked `supplementary` are commonly studied alongside the syllabus but are NOT
// printed in it, and the app labels them so.
// Run: node tools/qbank/commerce-syllabus.mjs   (rewrites the Commerce entry in data/syllabus/ugc-p2.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const S = (name, subtopics, extra = {}) => ({ name, subtopics, ...extra });
const SUPP = { supplementary: true, note: 'Not printed in the official syllabus; commonly studied with this unit.' };

export const UNITS = [
  ['Business Environment and International Business', [
    ['Business Environment', [
      S('Concepts and elements of business environment', ['Concept of business environment', 'Internal and external environment', 'Micro and macro environment', 'Elements and dimensions of business environment']),
      S('Economic environment: economic systems and economic policies', ['Economic systems: capitalism, socialism, mixed economy', 'Monetary policy', 'Fiscal policy', 'Economic planning and reforms']),
      S('Political and legal environment', ['Role of government in business', 'Consumer Protection Act (2019)', 'Foreign Exchange Management Act (FEMA), 1999']),
      S('Socio-cultural environment and Corporate Social Responsibility', ['Socio-cultural factors and their influence on business', 'Corporate Social Responsibility (CSR)', 'CSR under section 135 of the Companies Act, 2013']),
    ]],
    ['International Business and Trade', [
      S('Scope of international business, globalization and modes of entry', ['Scope and importance of international business', 'Globalization and its drivers', 'Modes of entry: exporting, licensing, franchising, contract manufacturing, joint ventures, wholly owned subsidiaries']),
      S('Theories of international trade', ['Mercantilism', 'Absolute advantage', 'Comparative advantage', 'Heckscher-Ohlin theory and Leontief paradox', 'Product life cycle theory', 'New trade theory and Porter\'s diamond']),
      S('Government intervention, trade barriers and India\'s foreign trade policy', ['Government intervention in international trade', 'Tariff barriers', 'Non-tariff barriers', 'India\'s foreign trade policy', 'Export-import procedures and documentation (supplementary)']),
      S('Foreign direct investment and foreign portfolio investment', ['FDI and FPI', 'Types of FDI', 'Costs and benefits of FDI to home and host countries', 'Trends in FDI', 'India\'s FDI policy']),
      S('Balance of payments', ['Importance of BOP', 'Components of BOP: current account, capital account, official reserves', 'BOP disequilibrium']),
    ]],
    ['Regional Integration and International Institutions', [
      S('Regional economic integration and regional trade agreements', ['Levels of regional economic integration', 'Trade creation and trade diversion effects', 'European Union (EU)', 'ASEAN', 'SAARC', 'NAFTA (USMCA)']),
      S('International economic institutions: IMF, World Bank and UNCTAD', ['International Monetary Fund', 'World Bank group', 'UNCTAD']),
      S('World Trade Organisation and its agreements', ['Functions and objectives of WTO', 'Agreement on Agriculture', 'GATS', 'TRIPS', 'TRIMS']),
    ]],
  ]],
  ['Accounting and Auditing', [
    ['Financial and Partnership Accounting', [
      S('Basic accounting principles, concepts and postulates', ['Accounting principles', 'Accounting concepts', 'Accounting conventions and postulates']),
      S('Partnership accounts: admission, retirement and death', ['Admission of a partner', 'Retirement of a partner', 'Death of a partner', 'Goodwill valuation and treatment']),
      S('Dissolution and insolvency of partnership firms', ['Dissolution of partnership firms', 'Insolvency of partners: Garner v. Murray rule', 'Piecemeal distribution']),
    ]],
    ['Corporate Accounting', [
      S('Issue, forfeiture and reissue of shares', ['Issue of shares', 'Forfeiture of shares', 'Reissue of forfeited shares', 'Debentures (supplementary)']),
      S('Liquidation of companies', ['Liquidator\'s final statement of account', 'Order of payments in liquidation']),
      S('Acquisition, merger, amalgamation and reconstruction', ['Amalgamation in the nature of merger and purchase', 'Purchase consideration', 'Internal and external reconstruction']),
      S('Holding company accounts', ['Consolidated balance sheet', 'Minority interest', 'Pre- and post-acquisition profits', 'Cost of control']),
    ]],
    ['Cost and Management Accounting', [
      S('Marginal costing and break-even analysis', ['Marginal costing', 'Contribution and P/V ratio', 'Break-even analysis', 'Margin of safety']),
      S('Standard costing and variance analysis', ['Standard costing', 'Material, labour and overhead variances']),
      S('Budgetary control', ['Budgets and budgetary control', 'Flexible budgets', 'Zero-based budgeting']),
      S('Process costing', ['Process accounts', 'Normal and abnormal loss and gain', 'Equivalent production']),
      S('Activity based costing, costing for decision-making and modern costing techniques', ['Activity Based Costing (ABC)', 'Costing for decision-making', 'Life cycle costing', 'Target costing', 'Kaizen costing', 'Just-in-time (JIT)']),
    ]],
    ['Financial Statement Analysis and Contemporary Accounting', [
      S('Ratio analysis', ['Liquidity ratios', 'Solvency ratios', 'Profitability ratios', 'Activity (turnover) ratios']),
      S('Funds flow and cash flow analysis', ['Funds flow analysis', 'Cash flow analysis (AS 3 / Ind AS 7)']),
      S('Human resources, inflation and environmental accounting', ['Human Resources Accounting', 'Inflation Accounting', 'Environmental Accounting']),
      S('Indian Accounting Standards and IFRS', ['Indian Accounting Standards (Ind AS)', 'International Financial Reporting Standards (IFRS)', 'Convergence with IFRS']),
    ]],
    ['Auditing', [
      S('Independent financial audit, vouching, verification and valuation', ['Independent financial audit', 'Vouching', 'Verification and valuation of assets and liabilities']),
      S('Audit of financial statements, audit report and cost audit', ['Audit of financial statements', 'Audit report', 'Cost audit']),
      S('Recent trends in auditing', ['Management audit', 'Energy audit', 'Environment audit', 'Systems audit', 'Safety audit']),
    ]],
  ]],
  ['Business Economics', [
    ['Nature of Business Economics', [
      S('Meaning and scope of business economics and objectives of business firms', ['Meaning and scope of business economics', 'Objectives of business firms: profit, sales, growth, managerial theories']),
    ]],
    ['Demand and Consumer Behaviour', [
      S('Demand analysis: law of demand and AR-MR relationship', ['Law of demand', 'Exceptions to the law of demand', 'Relationship between AR and MR']),
      S('Elasticity of demand and its measurement', ['Price elasticity', 'Income and cross elasticity', 'Measurement of elasticity']),
      S('Consumer behaviour: utility analysis', ['Cardinal utility', 'Law of diminishing marginal utility', 'Law of equi-marginal utility', 'Consumer surplus']),
      S('Consumer behaviour: indifference curve analysis', ['Indifference curves and their properties', 'Budget line', 'Consumer equilibrium', 'Income, substitution and price effects']),
    ]],
    ['Production and Cost', [
      S('Law of variable proportions and returns to scale', ['Law of variable proportions', 'Law of returns to scale', 'Isoquants and isocost lines (supplementary)']),
      S('Theory of cost: short-run and long-run cost curves', ['Short-run cost curves', 'Long-run cost curves', 'Economies and diseconomies of scale']),
    ]],
    ['Market Forms and Pricing', [
      S('Price determination under perfect competition', ['Equilibrium of firm and industry', 'Short-run and long-run equilibrium']),
      S('Monopoly and price discrimination', ['Monopoly equilibrium', 'Price discrimination: degrees and conditions']),
      S('Monopolistic competition', ['Product differentiation', 'Selling costs', 'Excess capacity']),
      S('Oligopoly and price leadership model', ['Features of oligopoly', 'Kinked demand curve', 'Price leadership model']),
      S('Pricing strategies: skimming, penetration and peak load pricing', ['Price skimming', 'Price penetration', 'Peak load pricing']),
    ]],
    ['Supplementary: Macroeconomic Concepts', [
      S('National income, inflation and business cycles', ['National income concepts', 'Inflation and deflation', 'Business cycles'], SUPP),
    ]],
  ]],
  ['Business Finance', [
    ['Finance, Time Value and Cost of Capital', [
      S('Scope and sources of finance and lease financing', ['Scope of business finance', 'Sources of finance', 'Lease financing']),
      S('Time value of money', ['Compounding and discounting', 'Annuities and perpetuities']),
      S('Cost of capital', ['Cost of debt, preference and equity capital', 'Cost of retained earnings', 'Weighted average cost of capital']),
    ]],
    ['Long-term Financial Decisions', [
      S('Capital structure', ['Net Income approach', 'Net Operating Income approach', 'Traditional approach', 'Modigliani-Miller theory', 'Operating, financial and combined leverage (supplementary)']),
      S('Capital budgeting decisions', ['Conventional techniques: payback, accounting rate of return', 'Scientific (discounted) techniques: NPV, IRR, profitability index', 'Risk and uncertainty in capital budgeting']),
      S('Dividend decision: theories and policies', ['Walter model', 'Gordon model', 'Modigliani-Miller dividend irrelevance', 'Dividend policies']),
    ]],
    ['Working Capital, Risk and Securitization', [
      S('Working capital management', ['Operating cycle', 'Cash management', 'Receivables management', 'Inventory management']),
      S('Risk and return analysis', ['Risk and return measures', 'Diversification', 'CAPM and beta']),
      S('Asset securitization', ['Concept and process of securitization', 'Special purpose vehicle', 'Benefits and risks']),
    ]],
    ['International Finance', [
      S('International monetary system', ['Gold standard', 'Bretton Woods system', 'Exchange rate regimes']),
      S('Foreign exchange market, exchange rate risk and hedging', ['Foreign exchange market', 'Spot and forward rates', 'Exchange rate risk: transaction, translation, economic', 'Hedging techniques']),
      S('International financial markets and instruments: Euro currency, GDRs and ADRs', ['Euro currency market', 'Global Depository Receipts', 'American Depository Receipts', 'External commercial borrowings']),
      S('International arbitrage and multinational capital budgeting', ['Locational and triangular arbitrage', 'Covered interest arbitrage and interest rate parity', 'Multinational capital budgeting']),
    ]],
  ]],
  ['Business Statistics and Research Methods', [
    ['Descriptive Statistics', [
      S('Measures of central tendency', ['Arithmetic mean', 'Median and quartiles', 'Mode', 'Geometric and harmonic mean']),
      S('Measures of dispersion', ['Range', 'Quartile deviation', 'Mean deviation', 'Standard deviation and variance', 'Coefficient of variation']),
      S('Measures of skewness', ['Karl Pearson\'s coefficient of skewness', 'Bowley\'s coefficient of skewness', 'Kurtosis (supplementary)']),
      S('Correlation and regression of two variables', ['Karl Pearson\'s correlation', 'Spearman\'s rank correlation', 'Regression lines and coefficients']),
    ]],
    ['Probability and Distributions', [
      S('Approaches to probability and Bayes\' theorem', ['Classical, relative-frequency and subjective approaches', 'Addition and multiplication theorems', 'Conditional probability', 'Bayes\' theorem']),
      S('Probability distributions: binomial, Poisson and normal', ['Binomial distribution', 'Poisson distribution', 'Normal distribution']),
    ]],
    ['Research Methods', [
      S('Research: concept, types and research designs', ['Concept of research', 'Types of research', 'Research designs: exploratory, descriptive, experimental']),
      S('Data: collection and classification of data', ['Primary and secondary data', 'Questionnaire and schedule', 'Classification and tabulation']),
      S('Report writing', ['Types of research reports', 'Structure of a report', 'Referencing and bibliography']),
    ]],
    ['Sampling and Hypothesis Testing', [
      S('Sampling and estimation', ['Probability and non-probability sampling', 'Sampling distribution', 'Central limit theorem', 'Standard error', 'Statistical estimation and confidence intervals']),
      S('Hypothesis testing: z-test, t-test and ANOVA', ['Null and alternative hypotheses', 'Type I and Type II errors', 'z-test', 't-test', 'ANOVA (F-test)']),
      S('Chi-square and non-parametric tests', ['Chi-square test', 'Mann-Whitney test (U-test)', 'Kruskal-Wallis test (H-test)', 'Rank correlation test']),
    ]],
  ]],
  ['Business Management and Human Resource Management', [
    ['Principles of Management', [
      S('Principles and functions of management', ['Functions of management', 'Fayol\'s principles', 'Scientific management (Taylor)', 'Evolution of management thought (supplementary)']),
      S('Organization structure: formal and informal organizations and span of control', ['Formal and informal organizations', 'Span of control', 'Types of organization structure']),
      S('Responsibility and authority: delegation and decentralization', ['Authority and responsibility', 'Delegation of authority', 'Decentralization']),
      S('Motivation: concept and theories', ['Maslow', 'Herzberg', 'McGregor Theory X and Y', 'Vroom expectancy', 'Equity and other theories']),
      S('Leadership: concept and theories', ['Trait and behavioural theories', 'Contingency and situational theories', 'Leadership styles']),
      S('Corporate governance and business ethics', ['Corporate governance', 'Business ethics']),
    ]],
    ['Human Resource Management', [
      S('HRM concept, role and functions, human resource planning and succession planning', ['Concept, role and functions of HRM', 'Human resource planning', 'Succession planning']),
      S('Recruitment and selection', ['Sources of recruitment', 'Selection process and tests']),
      S('Training and development', ['Training methods', 'Management development', 'Evaluation of training']),
      S('Compensation management: job evaluation, incentives and fringe benefits', ['Job evaluation', 'Incentives', 'Fringe benefits']),
      S('Performance appraisal including 360 degree appraisal', ['Appraisal methods', '360 degree performance appraisal', 'Appraisal errors']),
      S('Collective bargaining and workers\' participation in management', ['Collective bargaining', 'Workers\' participation in management']),
    ]],
    ['Organisational Behaviour', [
      S('Personality, perception, attitudes and emotions', ['Personality', 'Perception', 'Attitudes', 'Emotions']),
      S('Group dynamics, power and politics', ['Group dynamics', 'Power and politics']),
      S('Conflict, negotiation and stress management', ['Conflict and negotiation', 'Stress management']),
      S('Organizational culture, organizational development and change', ['Organizational culture', 'Organizational development', 'Organizational change']),
    ]],
  ]],
  ['Banking and Financial Institutions', [
    ['Financial System and Banks', [
      S('Overview of Indian financial system', ['Components of the financial system', 'Financial intermediation']),
      S('Types of banks', ['Commercial banks', 'Regional Rural Banks (RRBs)', 'Foreign banks', 'Cooperative banks', 'Small finance banks and payments banks (supplementary)']),
      S('Reserve Bank of India: functions, role and monetary policy management', ['Functions of RBI', 'Role of RBI', 'Monetary policy management and instruments']),
    ]],
    ['Banking and Financial Sector Reforms', [
      S('Banking sector reforms and Basel norms', ['Banking sector reforms in India', 'Basel norms and capital adequacy']),
      S('Risk management and NPA management', ['Risk management in banks', 'NPA classification and management']),
      S('Financial sector reforms including financial inclusion', ['Financial sector reforms', 'Financial inclusion']),
    ]],
    ['Financial Markets, Institutions and Regulators', [
      S('Money market', ['Money market instruments', 'Call money, treasury bills, commercial paper, certificates of deposit']),
      S('Capital market and government securities market', ['Primary and secondary capital market', 'Government securities market']),
      S('Financial institutions: DFIs, NBFCs, mutual funds and pension funds', ['Development Finance Institutions (DFIs)', 'Non-Banking Financial Companies (NBFCs)', 'Mutual funds', 'Pension funds']),
      S('Financial regulators in India', ['RBI', 'SEBI', 'IRDAI', 'PFRDA', 'Other regulators']),
    ]],
    ['Digital Banking and Insurance', [
      S('Digitisation of banking and financial services', ['Internet banking', 'Mobile banking', 'Digital payments systems: NEFT, RTGS, IMPS, UPI']),
      S('Insurance: types, risk classification and management, insurability and re-insurance', ['Life and non-life insurance', 'Risk classification and management', 'Factors limiting the insurability of risk', 'Re-insurance']),
      S('Regulatory framework of insurance: IRDA and its role', ['IRDA(I) and its role', 'Regulatory framework of insurance']),
    ]],
  ]],
  ['Marketing Management', [
    ['Marketing Fundamentals', [
      S('Marketing: concept, approaches and marketing mix', ['Concept of marketing', 'Approaches to marketing', 'Marketing mix: 4Ps and 7Ps']),
      S('Strategic marketing planning', ['Strategic marketing planning', 'Portfolio tools (BCG, Ansoff)']),
      S('Market segmentation, targeting and positioning', ['Market segmentation', 'Targeting', 'Positioning']),
    ]],
    ['Product and Pricing Decisions', [
      S('Product decisions: concept, product line and product mix', ['Product concept and levels', 'Product line decisions', 'Product mix decisions', 'Branding and packaging (supplementary)']),
      S('Product life cycle and new product development', ['Product life cycle', 'New product development']),
      S('Pricing decisions: factors, policies and strategies', ['Factors affecting price determination', 'Pricing policies and strategies']),
    ]],
    ['Promotion and Distribution', [
      S('Promotion decisions and promotion mix', ['Role of promotion in marketing', 'Advertising', 'Personal selling', 'Publicity', 'Sales promotion tools and techniques', 'Promotion mix']),
      S('Distribution decisions: channels of distribution and channel management', ['Marketing channels', 'Channels of distribution', 'Channel management']),
      S('Logistics management', ['Logistics management']),
    ]],
    ['Consumers, Services and Trends', [
      S('Consumer behaviour and consumer buying process', ['Consumer behaviour', 'Consumer buying process', 'Factors influencing consumer buying decisions']),
      S('Service marketing', ['Characteristics of services', 'Extended marketing mix', 'Service quality']),
      S('Trends in marketing', ['Social marketing', 'Online marketing', 'Green marketing', 'Direct marketing', 'Rural marketing', 'CRM']),
    ]],
  ]],
  ['Legal Aspects of Business', [
    ['Indian Contract Act, 1872', [
      S('Elements of a valid contract', ['Offer and acceptance', 'Consideration', 'Lawful object', 'Void and voidable agreements']),
      S('Capacity of parties and free consent', ['Capacity of parties', 'Coercion and undue influence', 'Fraud and misrepresentation', 'Mistake']),
      S('Discharge of contract, breach, remedies and quasi contracts', ['Discharge of a contract', 'Breach of contract and remedies against breach', 'Quasi contracts']),
      S('Special contracts: indemnity, guarantee, bailment and pledge', ['Contracts of indemnity and guarantee', 'Contracts of bailment and pledge']),
      S('Contracts of agency', ['Creation of agency', 'Rights and duties of agent and principal', 'Termination of agency']),
    ]],
    ['Sale of Goods and Negotiable Instruments', [
      S('Sale of Goods Act, 1930', ['Sale and agreement to sell', 'Conditions and warranties', 'Doctrine of Caveat Emptor', 'Rights of unpaid seller and rights of buyer']),
      S('Negotiable Instruments Act, 1881', ['Types of negotiable instruments', 'Negotiation and assignment', 'Dishonour and discharge of negotiable instruments']),
    ]],
    ['Company and Corporate Laws', [
      S('Companies Act, 2013: nature, kinds and formation of companies', ['Nature and kinds of companies', 'Company formation', 'Memorandum and articles of association']),
      S('Companies Act, 2013: management, meetings and winding up', ['Directors and management', 'Meetings', 'Winding up of a joint stock company']),
      S('Limited Liability Partnership', ['Structure of LLP', 'Procedure of formation of LLP in India']),
      S('The Competition Act, 2002', ['Objectives', 'Anti-competitive agreements', 'Abuse of dominant position', 'Combinations and the Competition Commission of India']),
    ]],
    ['Other Business Laws', [
      S('The Information Technology Act, 2000', ['Objectives and main provisions', 'Cyber crimes and penalties']),
      S('The Right to Information Act, 2005', ['Objectives and main provisions']),
      S('Intellectual Property Rights', ['Patents', 'Trademarks', 'Copyrights', 'Emerging issues in intellectual property']),
      S('Goods and Services Tax (GST)', ['Objectives and main provisions', 'Benefits of GST', 'Implementation mechanism', 'Working of dual GST']),
    ]],
  ]],
  ['Income-tax and Corporate Tax Planning', [
    ['Income-tax: Basic Concepts', [
      S('Basic concepts of income-tax', ['Previous year and assessment year', 'Person and assessee', 'Income and gross total income']),
      S('Residential status and tax incidence', ['Residential status of individuals', 'Residential status of other persons', 'Scope of total income']),
      S('Exempted incomes and agricultural income', ['Exempted incomes', 'Agricultural income']),
    ]],
    ['Computation of Income under Various Heads', [
      S('Income from salaries', ['Salary, allowances and perquisites', 'Standard deduction']),
      S('Income from house property', ['Annual value', 'Deductions under section 24']),
      S('Profits and gains of business or profession', ['Admissible and inadmissible expenses', 'Depreciation']),
      S('Capital gains', ['Short-term and long-term capital gains', 'Exemptions']),
      S('Income from other sources', ['Income from other sources']),
    ]],
    ['Total Income and Assessment of Individuals', [
      S('Deductions from gross total income', ['Deductions under Chapter VI-A']),
      S('Assessment of individuals', ['Computation of total income and tax liability', 'Old and new tax regimes', 'Rebate and surcharge']),
      S('Clubbing of incomes', ['Clubbing of incomes', 'Set-off and carry forward of losses (supplementary)']),
    ]],
    ['International Taxation', [
      S('Double taxation avoidance and transfer pricing', ['Double taxation and its avoidance mechanism', 'Transfer pricing']),
    ]],
    ['Corporate Tax Planning', [
      S('Corporate tax planning: concepts, avoidance versus evasion and techniques', ['Concepts and significance of corporate tax planning', 'Tax avoidance versus tax evasion', 'Techniques of corporate tax planning']),
      S('Tax considerations in specific business situations', ['Make or buy decisions', 'Own or lease an asset', 'Retain, renewal or replacement of asset', 'Shut down or continue operations']),
    ]],
    ['Tax Administration', [
      S('Deduction and collection of tax at source, advance tax and e-filing', ['Deduction and collection of tax at source (TDS/TCS)', 'Advance payment of tax', 'E-filing of income-tax returns']),
    ]],
  ]],
];

const p2 = n => String(n).padStart(2, '0');
export function commerceSubjectUnits() {
  return UNITS.map(([uname, chapters], ui) => {
    const uid = `ugc-p2-008-u${p2(ui + 1)}`;
    return {
      id: uid, number: ui + 1, name: uname,
      chapters: chapters.map(([cname, topics], ci) => ({
        id: `${uid}-c${p2(ci + 1)}`, name: cname,
        topics: topics.map((t, ti) => ({ id: `${uid}-c${p2(ci + 1)}-t${p2(ti + 1)}`, ...t })),
      })),
    };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'syllabus', 'ugc-p2.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const s = data.subjects.find(x => x.id === 'ugc-p2-008');
  s.units = commerceSubjectUnits();
  s.syllabusStatus = 'topics';
  s.verification = 'official-syllabus-transcribed';
  s.syllabusVersion = 'UGC NET Bureau syllabus (applicable from June 2019)';
  s.source = { type: 'official-syllabus', authority: 'University Grants Commission, NET Bureau', url: 'https://www.ugcnetonline.in/syllabus-new.php', document: 'NTA_All_R_Syllabus/08/Commerce_English.pdf', note: 'Units and sub-points transcribed from the official Commerce (08) syllabus. Topics group the official sub-points; items marked supplementary are not printed in the syllabus.' };
  writeFileSync(file, JSON.stringify(data, null, 1));
  const topics = s.units.flatMap(u => u.chapters.flatMap(c => c.topics));
  console.log(`Commerce: ${s.units.length} units, ${s.units.reduce((n, u) => n + u.chapters.length, 0)} chapters, ${topics.length} topics (${topics.filter(t => t.supplementary).length} supplementary).`);
  for (const u of s.units) console.log(`  U${u.number} ${u.chapters.flatMap(c => c.topics).length} topics  ${u.name}`);
}
