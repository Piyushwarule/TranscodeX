// services/config-ssm.js
const { SSMClient, GetParametersCommand } = require('@aws-sdk/client-ssm');

const DEFAULT_REGION = process.env.AWS_REGION || 'ap-southeast-2';
const SSM_PREFIX = process.env.SSM_PREFIX || '/n11838817/app'; // path prefix

// Map ENV -> SSM parameter name
const PARAM_MAP = {
  AWS_REGION   : `${SSM_PREFIX}/awsRegion`,     
  BUCKET_INPUT : `${SSM_PREFIX}/bucketInput`,
  BUCKET_OUTPUT: `${SSM_PREFIX}/bucketOutput`,
  TABLE_FILES  : `${SSM_PREFIX}/tableFiles`,
  TABLE_JOBS   : `${SSM_PREFIX}/tableJobs`,
};

async function loadFromSSM() {
  const ssm = new SSMClient({ region: DEFAULT_REGION });
  const names = Object.values(PARAM_MAP);

  const { Parameters = [], InvalidParameters = [] } =
    await ssm.send(new GetParametersCommand({ Names: names, WithDecryption: false }));

  if (InvalidParameters.length) {
    console.warn('[SSM] Missing params:', InvalidParameters.join(', '));
  }

  const byName = new Map(Parameters.map(p => [p.Name, p.Value]));
  for (const [envKey, ssmName] of Object.entries(PARAM_MAP)) {
    const v = byName.get(ssmName);
    if (v != null) process.env[envKey] = v; // set non-secrets in env
  }

  console.log('[SSM] Loaded from', SSM_PREFIX,
              Object.keys(PARAM_MAP).filter(k => process.env[k]));
}

module.exports = { loadFromSSM };
