<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Controller;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\App\IAppManager;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\EmptyContentSecurityPolicy;
use OCP\AppFramework\Http\NotFoundResponse;
use OCP\AppFramework\Http\Response;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;
use OCP\L10N\IFactory;
use OCP\Util;

/**
 * Shows the app. It runs in a frame, so that its styles and those of Nextcloud do not get in each other's way.
 * The plans go through WebDAV, straight from the browser: shares, versions and the trash bin are those of Files.
 */
class PageController extends Controller {
	/** Share links hold the whole plan after the #, so they open on the public site, without an account here. */
	private const SHARE = 'https://bvweerd.github.io/home_electrical_plans/app/';

	private const LIBRARIES = [
		'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/',
		'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/',
		'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/',
	];

	public function __construct(
		IRequest $request,
		private IAppManager $apps,
		private IURLGenerator $urls,
		private IUserSession $session,
		private IFactory $languages,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/')]
	public function index(): TemplateResponse {
		Util::addStyle(Application::APP_ID, 'frame');
		$response = new TemplateResponse(Application::APP_ID, 'main', ['frame' => $this->urls->linkToRoute('home_electrical_plans.page.frame')]);
		$csp = new ContentSecurityPolicy();
		$csp->addAllowedFrameDomain("'self'");
		$response->setContentSecurityPolicy($csp);
		return $response;
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/frame')]
	public function frame(): DataDisplayResponse {
		$html = (string)file_get_contents($this->folder() . '/app/index.html');
		$uid = $this->session->getUser()?->getUID() ?? '';
		$host = [
			'uid' => $uid,
			'dav' => $this->urls->getWebroot() . '/remote.php/dav',
			'data' => $this->urls->linkToRoute('home_electrical_plans.page.data', ['name' => 'xx']),
			'files' => $this->urls->linkToRoute('files.view.index'),
			'show' => $this->urls->getWebroot() . '/index.php/f/',
			'share' => self::SHARE,
			'lang' => $this->languages->getUserLanguage($this->session->getUser()),
		];
		$attribute = static fn (string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
		$base = $this->apps->getAppWebPath(Application::APP_ID) . '/web/' . $this->version() . '/app/';
		$html = str_replace('{base}', $attribute($base), $html);
		$html = str_replace('<head>', '<head><meta name="nextcloud" content="' . $attribute(json_encode($host, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)) . '">', $html);
		$response = new DataDisplayResponse($html, 200, ['Content-Type' => 'text/html; charset=utf-8']);
		// Scripts of this server, and the import map by its hash. To import a drawing the browser gets pdf.js and Tesseract from
		// jsDelivr, in the versions that ui/importer.js names; the drawing itself stays in the browser.
		$csp = new EmptyContentSecurityPolicy();
		$csp->addAllowedScriptDomain("'self'")->addAllowedScriptDomain('blob:')->allowEvalWasm(true);
		if (preg_match('/<script type="importmap">(.*?)<\/script>/s', $html, $map)) {
			$csp->addAllowedScriptDomain("'sha256-" . base64_encode(hash('sha256', $map[1], true)) . "'");
		}
		foreach (self::LIBRARIES as $library) {
			$csp->addAllowedScriptDomain($library);
		}
		$csp->addAllowedWorkerSrcDomain("'self'")->addAllowedWorkerSrcDomain('blob:')->addAllowedWorkerSrcDomain(self::LIBRARIES[0]);
		$csp->addAllowedStyleDomain("'self'")->allowInlineStyle(true);
		$csp->addAllowedImageDomain("'self'")->addAllowedImageDomain('data:')->addAllowedImageDomain('blob:');
		$csp->addAllowedConnectDomain("'self'")->addAllowedConnectDomain('data:')->addAllowedConnectDomain('blob:')->addAllowedConnectDomain('https://cdn.jsdelivr.net/npm/');
		$csp->addAllowedFrameAncestorDomain("'self'");
		$csp->addAllowedFormActionDomain("'self'");
		$response->setContentSecurityPolicy($csp);
		return $response;
	}

	/** The rules, the catalogue and the translations: not every web server hands out the .yaml and .json files of an app. */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/data/{name}', requirements: ['name' => '[a-z_]+'])]
	public function data(string $name): Response {
		$file = $this->folder() . '/data/' . $name;
		if (preg_match('/^[a-z_]+$/D', $name) !== 1 || !is_file($file)) {
			return new NotFoundResponse();
		}
		return new DataDisplayResponse((string)file_get_contents($file), 200, ['Content-Type' => 'text/plain; charset=utf-8']);
	}

	/** The folder has the version in its name: browsers may keep its files for months. */
	private function version(): string {
		return trim((string)file_get_contents($this->apps->getAppPath(Application::APP_ID) . '/web/current'));
	}

	private function folder(): string {
		return $this->apps->getAppPath(Application::APP_ID) . '/web/' . $this->version();
	}
}
