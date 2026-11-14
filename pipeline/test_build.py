import unittest
from collections import defaultdict

from pipeline.build import aggregate, daily_values, render_history, validate


class HarmonizationTest(unittest.TestCase):
    def test_same_day_cell_union_and_coverage(self):
        day = '2020-01-01'
        missing = '2020-01-02'
        coverage = defaultdict(set, terra={day, missing}, aqua={day}, snpp={day})
        actual = daily_values([day, missing], coverage, {day: {'terra': 3, 'aqua': 2}},
                              {(day, 'terra'): {(0, 0), (1, 1)}, (day, 'aqua'): {(1, 1)}})
        self.assertEqual(actual[day]['modis'], {'active': 2, 'detections': 5})
        self.assertEqual(actual[day]['snpp']['active'], 0)
        self.assertNotIn('modis', actual[missing])
        self.assertEqual(aggregate(actual), {'2020-01': {}})

    def test_holdout_year_is_excluded_and_rejected_if_error_worsens(self):
        pairs = {'2020-01': (10, 10), '2021-01': (10, 10), '2022-01': (10, 100)}
        dataset = {month: {'modis': {'active': a}, 'snpp': {'active': b}} for month, (a, b) in pairs.items()}
        evidence = validate(dataset, 'modis')
        self.assertIsNotNone(evidence)
        self.assertEqual(evidence['predictions'][-1]['predicted'], 10)
        self.assertFalse(evidence['accepted'])

    def test_accepted_adjustment_fills_pre_reference_month(self):
        daily = {}
        for year in range(2010, 2014):
            for day in range(1, 32):
                values = {'modis': {'active': 10, 'detections': 15}}
                if year > 2010:
                    values['snpp'] = {'active': 20, 'detections': 30}
                daily[f'{year}-01-{day:02}'] = values
        months, evidence = render_history(daily, ('2010-01-01', '2013-01-31'))
        self.assertTrue(evidence['modis']['accepted'])
        self.assertEqual(months[0]['activity'], 620)
        self.assertEqual(months[0]['status'], 'calibrated')
        self.assertEqual(months[1]['status'], 'observed')


if __name__ == '__main__':
    unittest.main()
